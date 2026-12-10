package expo.modules.liquidglass

// The shaders that move a whole page: the lean and the ripple (glass-gather), the wave and the
// band a page turns behind (glass-sweep).
//
// On the web each is drawn into a canvas over the page, from a picture of the page. Here the page
// is moved itself: LEAN_AGSL and WAVE_PAGE_AGSL are effects on the page's own view, so what they
// bend is live (a list that scrolls, glass, a spinner). Only the old page of a turn is a picture,
// and WAVE_TOP_AGSL and BAND_TOP_AGSL draw it, with the colour, in a view over the page.
//
// A mip level cannot be read in an effect, which is how the web blurs. The page is drawn twice
// instead, sharp and blurred by the system, and the second is laid over the first by as much as
// a place is soft (`uSoft`: which of the two this one is).

/** The lean towards a point and the ripple out of it, as offsets. In dp. */
private const val LEAN_FIELD = """
uniform float uDpr;
uniform float2 uO;
uniform float uSpan;
uniform float uReach;
uniform float uScale;
uniform float uWidth;
uniform float2 uLean;
uniform float4 uWave;

// How far a place is moved by a lean this deep with a ripple this strong at uFront.
float2 moveAt(float2 px, float gather, float front, float ring) {
  float2 d = px - uO;
  float dist = length(d);
  float within = 1.0 - smoothstep(0.6 * uReach, uReach, dist);
  float2 move = d * gather * uLean.x * exp(-dist / (uLean.y * uSpan));
  if (ring > 0.0) {
    float u = (dist - front) / uWidth;
    float t = (u + 2.6) / 1.4;
    move -= (dist > 0.001 ? d / dist : float2(0.0)) * (exp(-u * u) * uWave.y - exp(-t * t) * uWave.z) * ring * uScale;
  }
  return move * within;
}
"""

internal const val LEAN_AGSL = """
uniform shader content;
$LEAN_FIELD
uniform float2 uSize;
uniform float uSoft;
uniform float uMost;
uniform float uGather;
uniform float uHaze;
uniform float uFront;
uniform float uRing;
uniform float uSplit;
uniform float uAbove;
uniform float4 uKeep;
uniform float uKeepR;
uniform float uSink;

float4 page(float2 p) {
  return content.eval(clamp(p * uDpr, float2(0.5), uSize - 0.5));
}

half4 main(float2 frag) {
  float2 px = frag / uDpr;
  // What was pressed is left as it is: the page leans in around it. (Or it goes in with it, by uSink.)
  if (uKeep.z > 0.0) {
    float2 inside = uO + (px - uO) * (1.0 + uSink);
    float2 q = abs(inside - uKeep.xy) - uKeep.zw + uKeepR;
    if (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uKeepR < 0.0) return uSoft > 0.5 ? half4(0.0) : half4(page(inside));
  }
  if (px.y < uAbove) return uSoft > 0.5 ? half4(0.0) : half4(content.eval(frag));
  float2 d = px - uO;
  float dist = length(d);
  float within = 1.0 - smoothstep(0.6 * uReach, uReach, dist);
  float near = exp(-dist / (uLean.y * uSpan));
  float blur = uHaze * uWave.x * uScale * near * near * smoothstep(48.0, 48.0 + 0.22 * uSpan, dist);
  float u = (dist - uFront) / uWidth;
  float w = (u * 0.5 + 0.2) / 0.9;
  blur += uWave.w * uScale * uRing * exp(-w * w);
  blur *= within;
  float2 sp = px + moveAt(px, uGather, uFront, uRing);
  if (uSoft > 0.5) {
    float t = clamp(blur / uMost, 0.0, 1.0);
    t = t * (2.0 - t);
    if (t <= 0.004) return half4(0.0);
    return half4(page(sp) * t);
  }
  float4 col = page(sp);
  // A hairline of colour either side of the crest.
  float split = exp(-u * u) * uRing * uSplit * uScale * within;
  if (split > 0.3) {
    float2 dir = dist > 0.001 ? d / dist : float2(0.0);
    col.r = page(sp + dir * split).r;
    col.b = page(sp - dir * split).b;
  }
  return half4(col);
}
"""

/** The wave's field (its distance, its normal and its lens), in the wave's own points. From Distortion Waves by Jakub Antalik (MIT, see WaveModel.kt). */
private const val WAVE_FIELD = """
uniform float2 uSize;
uniform float2 uPx;
uniform float2 uFlip;
uniform float uF[19];
uniform float uAmplitude;
uniform float uLensWidth;
uniform float uAberration;
uniform float uBlur;
uniform float uBlurAhead;
uniform float uBlurBehind;

// The wave goes up from the bottom or across from the left: from the top or the right it is that one in a mirror.
float2 toWave(float2 frag) {
  float2 p = frag / uPx * uSize;
  return mix(p, uSize - p, uFlip);
}
float2 toPx(float2 p) {
  float2 q = mix(p, uSize - p, uFlip);
  return clamp(q / uSize * uPx, float2(0.5), uPx - 0.5);
}

struct Field { float d; float2 n; float2 q; float2 raw; float g; };

float heldAt(float2 p) {
  if (uF[16] <= 0.0) return 1.0;
  return smoothstep(uF[16] * 0.9, uF[16] * 1.8, length(p - float2(uF[0], uF[1])));
}

Field fieldAt(float2 p) {
  float2 raw = p - float2(uF[0], uF[1]);
  float cs = cos(uF[14]);
  float sn = sin(uF[14]);
  float2 q = float2(cs * raw.x + sn * raw.y, -sn * raw.x + cs * raw.y);
  float spine = uF[2];
  float radius = uF[3];
  float squash = uF[4];
  float time = uF[5];
  float swell = uF[7];
  float mx = q.x * squash;
  float2 v = float2(max(abs(mx) - spine, 0.0), q.y);
  float l = max(length(v), 1e-3);
  float2 grad = float2(v.x * sign(q.x) * squash, v.y) / l;
  float g = max(length(grad), 1e-3);
  float bend;
  if (uF[15] > 0.5) {
    float a = atan(q.y, q.x);
    bend = 0.62 * sin(2.0 * a + time * 1.1) + 0.38 * sin(3.0 * a - time * 1.5 + 1.7);
  } else {
    float s = mx * 0.0058;
    bend = 0.62 * sin(s + time * 1.1) + 0.38 * sin(s * 2.1 - time * 1.5 + 1.7);
  }
  float2 n = grad / g;
  Field o;
  o.d = (l - radius) / g + swell * bend;
  o.n = float2(cs * n.x - sn * n.y, sn * n.x + cs * n.y);
  o.q = q;
  o.raw = raw;
  o.g = g;
  return o;
}

// Where a place reads the screen through the swell (xy) and how far its colours part (zw).
float4 lensAt(Field w, float2 p, float held) {
  float energy = uF[6];
  float gravity = uF[10];
  float u = w.d / (uLensWidth * (w.d > 0.0 ? 0.85 : 1.5));
  float lift = exp(-u * u);
  float r = max(length(w.raw), 1.0);
  float2 swollen = w.n * energy * uAmplitude * lift * held;
  float2 inward = w.raw / r;
  float2 s = p - swollen + inward * gravity * exp(-r / 900.0) * held;
  float2 split = (swollen - inward * gravity * exp(-r / 240.0) * held) * uAberration;
  return float4(s, split);
}

// The progressive blur's radius at a place.
float blurAt(Field w, float held) {
  float bu = w.d / (w.d > 0.0 ? uBlurAhead : uBlurBehind);
  return uF[6] * uBlur * exp(-bu * bu) * held;
}

float3 spectrum(int i) {
  if (i == 0) return float3(0.571, 0.0, 0.0);
  if (i == 1) return float3(0.343, 0.206, 0.0);
  if (i == 2) return float3(0.086, 0.588, 0.086);
  if (i == 3) return float3(0.0, 0.206, 0.343);
  return float3(0.0, 0.0, 0.571);
}
"""

/** The new page, live, as the wave crosses it. */
internal const val WAVE_PAGE_AGSL = """
uniform shader content;
$WAVE_FIELD
uniform float uSoft;

half4 main(float2 frag) {
  float2 p = toWave(frag);
  Field w = fieldAt(p);
  float held = heldAt(p);
  float4 at = lensAt(w, p, held);
  if (uSoft > 0.5) {
    float t = clamp(blurAt(w, held) / max(uBlur, 1e-3), 0.0, 1.0);
    t = t * (2.0 - t);
    if (t <= 0.004) return half4(0.0);
    return half4(content.eval(toPx(at.xy)) * t);
  }
  if (dot(at.zw, at.zw) < 0.0625) return content.eval(toPx(at.xy));
  float3 col = float3(0.0);
  for (int i = 0; i < 5; i++) {
    float along = float(i) / 4.0 * 2.0 - 1.0;
    col += float3(content.eval(toPx(at.xy + at.zw * along)).rgb) * spectrum(i);
  }
  return half4(half3(col), 1.0);
}
"""

/**
 * The old page's picture. It was taken with the page leaned in (`uTaken`), and the page has to
 * spring back as the wave leaves: a place now moved by a lean of `uGather` is looked up in the
 * leaned picture, by walking to where the picture holds it.
 */
private const val OLD_PAGE = """
uniform shader old0;
uniform shader old1;
uniform shader old2;
uniform float2 uPage;
uniform float uTaken;
uniform float uGather;
uniform float uFront;
uniform float uRing;
uniform float4 uUnder;
uniform float uUnderR;
uniform float uUnderA;

// px → px in the picture.
float2 unlean(float2 at) {
  if (uTaken <= 0.0 && uRing <= 0.0) return at;
  float2 px = at / uDpr;
  float2 want = px + moveAt(px, uGather, uFront, uRing);
  float2 q = want;
  for (int i = 0; i < 4; i++) q = want - moveAt(q, uTaken, 0.0, 0.0);
  return clamp(q * uDpr, float2(0.5), uPage - 0.5);
}

// What a ring comes out from under: how much of it still stands in front, at this place.
float underAt(float2 frag) {
  if (uUnder.z <= 0.0 || uUnderA <= 0.0) return 0.0;
  float2 q = abs(frag - uUnder.xy) - uUnder.zw + uUnderR;
  float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uUnderR;
  return (1.0 - smoothstep(-0.5 * uDpr, 0.5 * uDpr, edge)) * uUnderA;
}
"""

/** The old page ahead of the wave, and the wave's colour on the front and on the edges. */
internal const val WAVE_TOP_AGSL = """
$LEAN_FIELD
$WAVE_FIELD
$OLD_PAGE
uniform float uNear;
uniform float uOld;
uniform float3 uPal[9];
uniform float uPalCount;
uniform float3 uAheadC;
uniform float3 uBehindC;
uniform float uLead;
uniform float uTail;
uniform float uStrength;
uniform float uRimWidth;
uniform float uRimSoftness;
uniform float uUneven;
uniform float uPulse;
uniform float uHairW;
uniform float uHairO;
uniform float uHairWhite;
uniform float3 uLumps[$LUMPS];

const float coverZone = 60.0;
const float PI = 3.14159265;

float3 side(float2 s, float tn, float tf) {
  float2 at = unlean(toPx(s));
  float3 col = float3(old0.eval(at).rgb);
  if (tn > 0.0) col = mix(col, float3(old1.eval(at).rgb), tn);
  if (tf > 0.0) col = mix(col, float3(old2.eval(at).rgb), tf);
  return col;
}

float3 lensed(float2 s, float2 split, float tn, float tf) {
  if (dot(split, split) < 0.0625) return side(s, tn, tf);
  float3 o = float3(0.0);
  for (int i = 0; i < 5; i++) {
    float along = float(i) / 4.0 * 2.0 - 1.0;
    o += side(s + split * along, tn, tf) * spectrum(i);
  }
  return o;
}

float edgeSDF(float2 p, float2 halfSize) {
  float2 q = abs(p) - halfSize;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

// Along the edge of the screen, and how long it is. (The wave's area has square corners.)
float2 perimeterAt(float2 p, float2 h) {
  float ax = abs(p.x);
  float ay = abs(p.y);
  float P = 4.0 * (h.x + h.y);
  bool sideHit = ax > h.x ? true : (ay > h.y ? false : (h.x - ax) < (h.y - ay));
  if (sideHit) return float2(p.x >= 0.0 ? h.x + (p.y + h.y) : 3.0 * h.x + 2.0 * h.y + (h.y - p.y), P);
  return float2(p.y < 0.0 ? (p.x >= 0.0 ? p.x : P + p.x) : h.x + 2.0 * h.y + (h.x - p.x), P);
}

float rimThickness(float s, float P) {
  float t = 0.08;
  for (int i = 0; i < $LUMPS; i++) {
    float ds = s - uLumps[i].x;
    ds -= P * floor(ds / P + 0.5);
    float k = ds / uLumps[i].y;
    t += uLumps[i].z * exp(-k * k);
  }
  return t / 1.0498;
}

float dither(float2 p) { return fract(52.9829189 * fract(dot(p, float2(0.06711056, 0.00583715)))) - 0.5; }

float3 paletteAt(float u) {
  float x = fract(u) * uPalCount;
  float i = min(floor(x), uPalCount - 1.0);
  float j = i + 1.0 >= uPalCount ? 0.0 : i + 1.0;
  float m = fract(x);
  m = m * m * (3.0 - 2.0 * m);
  float3 a = uPal[0];
  float3 b = uPal[0];
  for (int k = 0; k < 9; k++) {
    if (float(k) == i) a = uPal[k];
    if (float(k) == j) b = uPal[k];
  }
  return mix(a, b, m);
}

float3 oklabToSRGB(float3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  float3 lin = clamp(float3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ), 0.0, 1.0);
  return mix(12.92 * lin, 1.055 * pow(lin, float3(1.0 / 2.4)) - 0.055, step(float3(0.0031308), lin));
}

// The colour at a place, premultiplied (waveBand).
float4 colourAt(Field w, float2 p, float2 frag, float held) {
  float d = w.d;
  float time = uF[5];
  float glow = uF[11];
  float rim = uF[13];
  float2 c = p - uSize * 0.5;
  float inset = max(-edgeSDF(c, uSize * 0.5), 0.0);
  bool nearEdge = rim > 0.0 && inset < max(uRimWidth * 2.2 * (1.0 + 1.9 * uUneven), uHairW * 0.5 + 0.75);
  if (glow <= 0.0 && !nearEdge) return float4(0.0);
  bool ring = uF[15] > 0.5;
  float turn = atan(w.q.y, w.q.x);
  float along = w.q.x * 0.0068;
  float lobes = ring
    ? 0.5 + 0.5 * sin(2.0 * turn + time * 1.4) * cos(turn - time * 0.7 + 1.2)
    : 0.5 + 0.5 * sin(along * 1.3 + time * 1.4) * cos(along * 0.6 - time * 0.7 + 1.2);
  float bandA = 0.0;
  if (glow > 0.0 && d < uLead) {
    if (d >= 0.0) {
      float k = 1.0 - d / uLead;
      bandA = k * k * k * (k * (k * 6.0 - 15.0) + 10.0);
    } else {
      bandA = pow(1.0 - clamp(-d / (uTail * mix(0.6, 1.3, lobes)), 0.0, 1.0), 2.3);
    }
    bandA *= glow * uStrength * mix(0.6, 1.0, exp(-inset / 140.0)) * held;
  }
  float aroundA = atan(c.y / uSize.y, c.x / uSize.x);
  float rimA = 0.0;
  float hairA = 0.0;
  float shimmer = 0.5;
  if (nearEdge) {
    float2 edge = perimeterAt(c, uSize * 0.5);
    float thickness = 1.0;
    if (uUneven > 0.0) thickness = max(1.0 + (rimThickness(edge.x, edge.y) - 1.0) * uUneven, 0.04);
    float hk = inset / (uRimWidth * thickness);
    float hug = exp(-hk * hk);
    float reached = 1.0 - smoothstep(-uLead * 0.7, uLead * 0.5, d);
    float kept = smoothstep(-uRimSoftness, uRimSoftness, d + (uF[3] - uF[12]) / w.g);
    shimmer = 0.5 + 0.5 * sin(time * 3.4 - edge.x / edge.y * 4.0 * PI);
    rimA = hug * reached * kept * rim * mix(1.0, 0.7 + 0.3 * shimmer, uPulse);
    if (uHairW > 0.0) {
      float line = 1.0 - smoothstep(uHairW * 0.5, uHairW * 0.5 + 0.75, inset);
      float hairKept = smoothstep(-uRimSoftness, uRimSoftness, d + (uF[3] - uF[18]) / w.g);
      hairA = line * reached * hairKept * rim * uHairO
        * mix(0.5, 1.0, smoothstep(0.1, 1.5, thickness))
        * mix(1.0, 0.55 + 0.45 * shimmer, uPulse);
    }
  }
  float a = 1.0 - (1.0 - bandA) * (1.0 - rimA);
  float total = 1.0 - (1.0 - a) * (1.0 - hairA);
  if (total <= 0.0005) return float4(0.0);
  float flow = 0.62 + (ring ? turn / (2.0 * PI) : along * 0.2) + time * 0.13 + d * 0.0015 + (ring ? 0.0 : 0.05 * sin(w.q.y * 0.009 + time));
  float3 lab = paletteAt(flow);
  float e1 = (d - 30.0) / 50.0;
  float e2 = (d + 84.0) / 72.0;
  float e3 = (d + 8.0) / 26.0;
  lab = mix(lab, uAheadC, 0.5 * exp(-e1 * e1));
  lab = mix(lab, uBehindC, 0.5 * exp(-e2 * e2));
  lab.yz *= 1.22;
  lab = mix(lab, float3(0.99, 0.0, 0.0), 0.7 * exp(-e3 * e3));
  float3 rimLab = paletteAt(aroundA / (2.0 * PI) + time * (0.12 + 0.25 * uPulse) + inset * 0.0012);
  rimLab.yz *= 1.1;
  lab = mix(lab, rimLab, rimA / (rimA + bandA + 1e-4));
  float3 rgb = oklabToSRGB(lab);
  if (hairA > 0.0) {
    float3 hair = mix(oklabToSRGB(rimLab), float3(1.0), uHairWhite * (0.5 + 0.5 * shimmer));
    rgb = (rgb * a * (1.0 - hairA) + hair * hairA) / total;
  }
  float noise = dither(frag) * 2.0 / 255.0;
  float over = clamp(total + noise, 0.0, 1.0);
  return float4(clamp(rgb + noise, 0.0, 1.0) * over, over);
}

half4 main(float2 frag) {
  float2 p = toWave(frag);
  Field w = fieldAt(p);
  float held = heldAt(p);
  // The old page is still there ahead of the front; behind it the page itself shows.
  float cover = uOld > 0.5 ? smoothstep(-coverZone, coverZone, w.d) : 0.0;
  float3 col = float3(0.0);
  if (cover > 0.0) {
    float4 at = lensAt(w, p, held);
    float radius = blurAt(w, held);
    float tn = clamp(radius / max(uNear, 1e-3), 0.0, 1.0);
    tn = tn * tn * (3.0 - 2.0 * tn);
    float tf = clamp((radius - uNear) / max(uBlur - uNear, 1e-3), 0.0, 1.0);
    tf = tf * tf * (3.0 - 2.0 * tf);
    col = lensed(at.xy, at.zw, tn, tf);
  }
  float4 over = colourAt(w, p, frag, held);
  float4 sum = float4(col * cover * (1.0 - over.a) + over.rgb, 1.0 - (1.0 - cover) * (1.0 - over.a));
  float kept = underAt(frag);
  if (kept > 0.0) sum = mix(sum, float4(float3(old0.eval(frag).rgb), 1.0), kept);
  return half4(sum);
}
"""

/** glimm's band (glimm.dev, MIT, Noman Ijaz), as the web kit's glass-sweep carries it, over the old page cut along its crest. */
internal const val BAND_TOP_AGSL = """
$LEAN_FIELD
$OLD_PAGE
uniform float uOld;
uniform float uSoftZone;
uniform float uTime;
uniform float uProgress;
uniform float uAlpha;
uniform float uTight;
uniform float2 uTravel;
uniform float uFrom;
uniform float uEdge;
uniform float uWake;
uniform float uLine;
uniform float uDots;
uniform float uLinger;
uniform float uDusk;
uniform float uTones;
uniform float uStops;
uniform float3 uC0;
uniform float3 uC1;
uniform float3 uC2;
uniform float3 uC3;
uniform float uHue;
uniform float uBrightness;
uniform float uSwell;
uniform float uCurve;
uniform float uCenter;
uniform float3 uPalA;
uniform float3 uPalB;
uniform float3 uPalC;
uniform float3 uPalD;

const float PI = 3.14159265359;

float3 pal(float t) {
  if (uStops < 0.5) return uPalA + uPalB * cos(2.0 * PI * (uPalC * t + uPalD));
  // Four colours in a ring, each run into the next.
  float f = fract(t) * 4.0;
  float k = smoothstep(0.0, 1.0, fract(f));
  if (f < 1.0) return mix(uC0, uC1, k);
  if (f < 2.0) return mix(uC1, uC2, k);
  if (f < 3.0) return mix(uC2, uC3, k);
  return mix(uC3, uC0, k);
}

// The band's own colour, premultiplied. d: from the crest, ahead of it positive; unit: what d is measured in, px.
float4 bandAt(float2 at, float2 s, float cross, float d, float unit) {
  float2 origin = uO * uDpr;
  if (uWake > 0.5 && uStops > 0.5) {
    // A front with a wake. From the front back: a pale line, the light colour, the vivid one,
    // then the deep one thinning out; ahead of it, a faint dark haze.
    float far = d * unit;
    float turn = uFrom > 3.5 ? atan(at.y - origin.y, at.x - origin.x) / (2.0 * PI) : cross;
    float uneven = 1.0 + uTones * (sin(turn * 2.0 * PI * 3.0 + uTime * 0.6) * 0.18 + sin(turn * 2.0 * PI * 7.0 - uTime * 0.4) * 0.08);
    float b = max(-far, 0.0) / (uWake * uneven);
    float a = max(far, 0.0) / (uWake * 0.3);
    float3 wakeCol = b < 0.07 ? mix(uC3, uC2, b / 0.07) : b < 0.22 ? mix(uC2, uC1, (b - 0.07) / 0.15) : mix(uC1, uC0, clamp((b - 0.22) / 0.4, 0.0, 1.0));
    float wakeA = step(far, 0.0) * min(0.9 * exp(-b * 4.5) + 0.35 * (1.0 - smoothstep(0.35, 1.0, b)), 1.0);
    float hazeA = step(0.0, far) * 0.45 * exp(-a * a * 1.6);
    float3 rgb = uC0 * 0.45 * hazeA + wakeCol * wakeA;
    float alpha = hazeA + wakeA;
    // Specks of light in the wake, each in a cell of its own, coming and going.
    float2 cell = floor(at / (16.0 * uDpr));
    float h = fract(sin(dot(cell, float2(127.1, 311.7))) * 43758.5453);
    float2 spot = (cell + 0.2 + 0.6 * float2(fract(h * 17.0), fract(h * 71.0))) * 16.0 * uDpr;
    float speck = step(1.0 - uDots * 0.35, h) * (1.0 - smoothstep(0.5 * uDpr, 1.5 * uDpr, distance(at, spot)));
    speck *= (0.5 + 0.5 * sin(uTime * 3.0 + h * 40.0)) * step(far, 0.0) * (1.0 - smoothstep(0.1, 1.0, b));
    rgb = rgb * (1.0 - speck) + float3(speck);
    alpha = alpha * (1.0 - speck) + speck;
    // The colour it leaves on the edges of the screen: pale as it arrives, then vivid, then deep, then gone.
    float behindIt = max(-d, 0.0);
    float inset = min(min(at.x, uPage.x - at.x), min(at.y, uPage.y - at.y)) / max(uEdge, 1.0);
    float age = clamp(behindIt / uLinger, 0.0, 1.0);
    float3 rimCol = age < 0.12 ? mix(uC3, uC2, age / 0.12) : age < 0.4 ? mix(uC2, uC1, (age - 0.12) / 0.28) : mix(uC1, uC0, (age - 0.4) / 0.6);
    rimCol = mix(rimCol, uC0, clamp(inset * 0.6, 0.0, 1.0));
    float rimA = exp(-inset * inset) * smoothstep(0.0, 0.04, behindIt) * (1.0 - smoothstep(0.55, 1.0, age)) * step(0.5, uEdge);
    rgb = rgb * (1.0 - rimA) + rimCol * rimA;
    alpha = alpha * (1.0 - rimA) + rimA;
    // The line at the front, over all of it.
    float line = 0.85 * exp(-far * far / (uLine * uLine));
    rgb = rgb * (1.0 - line) + mix(uC3, float3(1.0), 0.6) * line;
    alpha = alpha * (1.0 - line) + line;
    float k = min(uAlpha, 1.0);
    return float4(rgb * uBrightness * k, alpha * k);
  }
  float up = 1.0 - s.y;
  float band = exp(-d * d * uTight);
  // The slope of the crest, as if it stood up from the page: the colours turn with it.
  float slope = -2.0 * d * uTight * band;
  float3 N = normalize(float3(0.0, -slope * 0.18, 1.0));
  // A short, faint wake behind the crest, and a halo while it is mid-screen.
  float behind = max(-d, 0.0);
  float trail = smoothstep(0.0, 0.08, behind) * (1.0 - smoothstep(0.12, 0.65, behind)) * 0.10;
  float halo = exp(-d * d * 2.5) * 0.05 * 4.0 * uProgress * (1.0 - uProgress);
  // The colour it leaves on the edges of the screen, where it has passed.
  float inset = min(min(at.x, uPage.x - at.x), min(at.y, uPage.y - at.y)) / max(uEdge, 1.0);
  float rim = exp(-inset * inset) * smoothstep(0.0, 0.12, behind) * step(0.5, uEdge);
  float intensity = clamp(max(band, trail) + halo * (1.0 - band) + rim, 0.0, 1.0);
  float ripple = sin(cross * 12.0 + up * 3.0 + uTime * 0.40) * 0.015;
  float t = N.y * 0.08 + up * 0.90 + cross * 0.16 + ripple + uHue + uTime * 0.04;
  // Several tones at once: the colours run across the band, front to back, and drift along it.
  float along = uFrom > 3.5 ? atan(at.y - origin.y, at.x - origin.x) / (2.0 * PI) : cross;
  t += uTones * (d * 2.4 + sin(along * 2.0 * PI * 2.0 + uTime * 0.30) * 0.14 + sin(along * 2.0 * PI * 5.0 - uTime * 0.22) * 0.06);
  // Neighbouring hues run into one another instead of standing in lanes (less so with tones on: they would run into one).
  float near = mix(0.18, 0.05, clamp(uTones, 0.0, 1.0));
  float3 col = (pal(t) * 0.50 + pal(t - near) * 0.25 + pal(t + near) * 0.25) * uBrightness;
  float3 H = normalize(normalize(float3(0.35, 0.55, 0.9)) + float3(0.0, 0.0, 1.0));
  float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.0);
  float spec = pow(clamp(dot(N, H), 0.0, 1.0), 80.0);
  // Weaker as it comes on and as it leaves the screen.
  float entry = mix(0.2, 1.0, 4.0 * uProgress * (1.0 - uProgress));
  float bodyA = intensity * uAlpha * entry;
  float high = band * uAlpha * entry * uSwell;
  float3 emit = (col * fresnel * 0.55 + float3(spec) * 1.1) * high;
  return float4(col * bodyA + emit, min(bodyA + (fresnel * 0.4 + spec * 0.9) * high, 1.0));
}

half4 main(float2 at) {
  float2 s = at / uPage;
  float pos = uTravel.x + uProgress * (uTravel.y - uTravel.x);
  float cross = s.x;
  float unit = uPage.y;
  float d;
  float cut;   // how far ahead of the crest, px: the old page is there, the new one behind it
  if (uFrom > 3.5) {
    d = distance(at, uO * uDpr) / uPage.y - pos;
    cut = d * unit;
  } else {
    bool sideways = uFrom > 1.5;
    float axis = sideways ? s.x : s.y;
    if (sideways) cross = s.y;
    if (mod(uFrom, 2.0) > 0.5) axis = 1.0 - axis;
    float shape = sideways ? uPage.x / uPage.y : uPage.y / uPage.x;
    if (sideways) unit = uPage.x;
    float c = (cross - uCenter) / 0.5;
    float cc = clamp(c, -1.0, 1.0);
    d = axis - pos + uCurve * cc * cc;
    cut = d * unit;
    float bend = 2.0 * uCurve * cc / 0.5 * (1.0 - smoothstep(1.0, 1.5, abs(c))) * shape;
    d /= sqrt(1.0 + bend * bend);
  }
  float zone = max(uSoftZone, 0.5);
  float cover = uOld > 0.5 ? smoothstep(-zone, zone, cut) : 0.0;
  float3 col = cover > 0.0 ? float3(old0.eval(unlean(at)).rgb) : float3(0.0);
  float4 over = clamp(bandAt(at, s, cross, d, unit), 0.0, 1.0);
  // The page under the band darkens a little while it leans in, least at the point it leans towards.
  if (uDusk > 0.0) over.a += (1.0 - over.a) * uDusk * (1.0 - exp(-distance(at, uO * uDpr) / (0.45 * min(uPage.x, uPage.y))));
  over.rgb *= 1.0 - underAt(at);
  over.a *= 1.0 - underAt(at);
  float4 sum = float4(col * cover * (1.0 - over.a) + over.rgb, 1.0 - (1.0 - cover) * (1.0 - over.a));
  float kept = uOld > 0.5 ? underAt(at) : 0.0;
  if (kept > 0.0) sum = mix(sum, float4(float3(old0.eval(at).rgb), 1.0), kept);
  return half4(half3(min(sum.rgb, float3(sum.a))), sum.a);
}
"""
