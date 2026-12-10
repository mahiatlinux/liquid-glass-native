package expo.modules.liquidglass

/**
 * The lens, in AGSL: the fragment shader of Liquid Glass UI's engine (engine.ts FRAGMENT, MIT,
 * https://github.com/bilalgursen/liquid-glass), ported whole. The same shape (body, droplets, a
 * melted blob, glass melting into its neighbours), bevel, bend (edge, radial, bezel), frost,
 * light (top reflection, inner shading, rim, fresnel, caustic, glow, pointer light), rim mirror
 * and drop shadow, in the same design units (the shading is designed for a lens 120 units tall).
 *
 * What Android changes:
 *  - `content` is the live picture of what lies behind the glass (the backdrop's RenderNode),
 *    read in device px with y down. It has no mip levels, so a reading "at level L" gathers four
 *    taps as far apart as that level's texels are (`backdropLod`).
 *  - Frost. Where the whole lens has one even frost (`uFrostPre`), the picture arrives already
 *    blurred by a RenderEffect and one bent reading is the frost. Otherwise (a frost that changes
 *    towards the rim, shows the sharp bend through, or a blob with glass of its own) the 32-tap
 *    spiral of the original runs here. The original's separate low-resolution frost pass was a
 *    WebGL saving and has no counterpart.
 *  - `around` is the small, pre-softened picture of what surrounds the glass, for the rim mirror.
 *  - There are no screen-space derivatives in AGSL: the edge is antialiased over one device px.
 *  - The front layer (labels that ride on a frosted lens) is the view's own children.
 */
internal const val GLASS_AGSL = """
uniform shader content;
uniform shader around;
uniform float2 uSize;
uniform float2 uCenter;
uniform float2 uHalf;
uniform float2 uLightDir;
uniform float uUnit;
uniform float uDevicePx;
uniform float uBevel;
uniform float uBodyX;
uniform float uBand;
uniform float4 uCorners;
uniform float4 uFieldCorners;
uniform float3 uDrop;
uniform float4 uDrops[4];
uniform float uDropCount;
uniform float4 uBlob;
uniform float2 uBlobShape;
uniform float2 uBlobNeck;
uniform float2 uBlobFade;
uniform float uRim;
uniform float uCaustic;
uniform float uInner;
uniform float uTopRefl;
uniform float uTopBase;
uniform float uRimWidth;
uniform float uFresnel;
uniform float uShadow;
uniform float uShadowSoft;
uniform float uShadowOffset;
uniform float uShadowFlush;
uniform float uLightMix;
uniform float uEdgeClear;
uniform float3 uSurface;
uniform float3 uColor;
uniform float3 uBorder;
uniform float uBorderWidth;
uniform float uBorderAlpha;
uniform float4 uOutline;
uniform float uOutlineWidth;
uniform float uTextured;
uniform float uRefract;
uniform float uMag;
uniform float uDisp;
uniform float uBlurCenter;
uniform float uBlurEdge;
uniform float uBlurShift;
uniform float uFrost;
uniform float uFrostBlur;
uniform float uFrostMix;
uniform float uFrostPre;
uniform float uFrostEdge;
uniform float uSaturation;
uniform float uBendCurve;
uniform float uEdgeBand;
uniform float2 uRadial;
uniform float4 uBezel;
uniform float uBezelShine;
uniform float4 uGlow;
uniform float2 uGlowHalo;
uniform float uGlowBlob;
uniform float4 uLight;
uniform float4 uBlobMat;
uniform float4 uBlobLine;
uniform float4 uBlobLook;
uniform float uCssPx;
uniform float4 uAroundBox;
uniform float2 uAroundSize;
uniform float uReach;
uniform float4 uMirror;
uniform float4 uSeen;
uniform float2 uBounce;
uniform float uFall;
uniform float uSoft;
uniform float2 uUnder;
uniform float uNearCount;
uniform float4 uNear[4];
uniform float4 uNearShape[4];
uniform float4 uNearTint[4];
uniform float4 uNearLine[4];
uniform float4 uNearLook[4];
uniform float4 uNearShade[4];
uniform float4 uNearMirror[4];
uniform float4 uNearGlow[4];
uniform float4 uNearLight[4];
uniform float2 uNearPair[4];
uniform float uNearFade;

// The spiral is turned by another angle at each pixel: 32 readings all laid out alike would show what
// lies behind as 32 faint copies of itself; turned, they melt into an even frost. (Interleaved
// gradient noise, Jimenez 2014.)
float turned(float2 p) {
  float2 px = floor(p / uDevicePx);
  return 6.2831853 * fract(52.9829189 * fract(dot(px, float2(0.06711056, 0.00583715))));
}

// design units (from the layer's top-left) -> the backdrop there
float3 backdrop(float2 d) {
  float2 q = clamp(d * uUnit, float2(0.5), uSize - float2(0.5));
  float4 c = float4(content.eval(q));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// ...read as a mip level would give it: four taps as far apart as that level's texels.
float3 backdropLod(float2 d, float lod) {
  if (lod < 0.4) return backdrop(d);
  float r = exp2(lod) * 0.35 / uUnit;
  float2 a = float2(0.7071, 0.7071) * r;
  float2 b = float2(-0.7071, 0.7071) * r;
  return (backdrop(d + a) + backdrop(d - a) + backdrop(d + b) + backdrop(d - b)) * 0.25;
}
// What surrounds the glass, at a point of the layer in design units. Where the picture is
// empty, or there is none, it is the surface colour. (The picture is softened when it is taken.)
float3 aroundAt(float2 d) {
  float2 st = clamp((d - uAroundBox.xy) / uAroundBox.zw, float2(0.002), float2(0.998));
  float4 c = float4(around.eval(st * uAroundSize));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// Frosted glass: the backdrop under a gaussian blur of deviation sigma (design units). Blurred
// beforehand (uFrostPre), one reading is the frost; else 32 taps on a golden-angle spiral out to
// 2.5 deviations.
float3 frosted(float2 p, float sigma) {
  if (uFrostPre > 0.5) return backdrop(p);
  float turn = turned(p);
  float3 sum = float3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323 + turn;
    float w = exp(-0.5 * r * r / (sigma * sigma));
    sum += backdrop(p + r * float2(cos(a), sin(a))) * w;
    total += w;
  }
  return sum / total;
}
// The sharp bend: the backdrop at p pushed by bend, its colours split slightly.
float3 bent(float2 p, float2 bend, float split, float lod) {
  if (split < 0.002) return backdropLod(p + bend, lod);
  return float3(
    backdropLod(p + bend * (1.0 + split), lod).r,
    backdropLod(p + bend, lod).g,
    backdropLod(p + bend * (1.0 - split), lod).b);
}
float roundRect(float2 p, float2 b, float r) {
  float2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// The body: a rounded box with a radius of its own in each corner.
float bodyRect(float2 p, float4 r) {
  return roundRect(p, uHalf, p.x < 0.0 ? (p.y < 0.0 ? r.x : r.w) : (p.y < 0.0 ? r.y : r.z));
}
float melt(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(a, b, h) - k * h * (1.0 - h);
}
// The glass shape: a pill body, smoothly unioned with a separating droplet.
float bodyShape(float2 p) {
  float body = bodyRect(p - float2(uBodyX, 0.0), uCorners);
  if (uDrop.y > 0.0) {
    float d = length(p - float2(uDrop.x, 0.0)) - uDrop.y;
    float k = max(uDrop.z, 1e-3);
    float h = clamp(0.5 + 0.5 * (d - body) / k, 0.0, 1.0);
    body = mix(d, body, h) - k * h * (1.0 - h);
  }
  // A row of droplets: each melts into the body and the droplets before it, so they leave as a chain.
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uDropCount) break;
    body = melt(length(p - uDrops[i].xy) - uDrops[i].z, body, max(uDrops[i].w, 1e-3));
  }
  return body;
}
// ...and with the optional second box (uBlobShape.y = its bridge softness, 0 = none).
float blobSoft(float2 p) {
  float k = uBlobShape.y;
  if (uBlobNeck.y > 0.0) {
    float n = (p.x - uBlobNeck.x) / uBlobNeck.y;
    // A peaked falloff: as the softness drops, the bridge thins into a thread before it breaks.
    k *= exp(0.2 - sqrt(n * n + 0.04));
  }
  // On a small body the bridge belongs to the side that faces the second box: towards the far
  // edge the softness fades out (uBlobFade: how much, and how far in), or it raises a ridge there.
  if (uBlobFade.x > 0.0) {
    float back = smoothstep(-uHalf.y, -uHalf.y + 2.0 * uHalf.y * max(uBlobFade.y, 0.01), p.y * sign(uBlob.y));
    k *= mix(1.0, back, uBlobFade.x);
  }
  return max(k, 1e-3);
}
// The glass's own shape: the body, its droplet and its blob.
float selfShape(float2 p) {
  float s = bodyShape(p);
  if (uBlobShape.y <= 0.0) return s;
  return melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), s, blobSoft(p));
}
// The shape: its own, melted into every glass within reach (cohesion).
float shape(float2 p) {
  float s = selfShape(p);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    s = melt(roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].x), s, max(uNearShape[i].z, 1e-3));
  }
  return s;
}
// What casts the drop shadow: the body alone once a blob has a glass of its own.
float caster(float2 p) {
  if (uBlobShape.y > 0.0 && uBlobLine.z > 0.5) return bodyShape(p);
  return shape(p);
}
// The body with corners at least as round as the bend is deep (see uBand in main).
float field(float2 p) {
  float f = bodyRect(p - float2(uBodyX, 0.0), uFieldCorners);
  if (uBlobShape.y > 0.0) f = melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), f, blobSoft(p));
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    f = melt(roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].y), f, max(uNearShape[i].z, 1e-3));
  }
  return f;
}
// The reference darkens linear colour; on sRGB values the same factor is k^(1/2.2).
float dim1(float k) { return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2); }
float3 dim3(float3 k) { return pow(clamp(k, 0.0, 1.0), float3(1.0 / 2.2)); }
float heightAt(float2 p, float bevel) {
  float t = pow(clamp(-shape(p) / bevel, 0.0, 1.0), 1.0 / 1.4);
  return sqrt(1.0 - (1.0 - t) * (1.0 - t));
}
// Radial bend (a card's): towards the centre, strongest at the rim, fading over the half size.
// uRadial is the full bend per axis (design units); uEdgeBand / 0.35 = bendDepth.
float radialRatio(float d) {
  return clamp(1.0 - abs(d) / (min(uHalf.x, uHalf.y) * uEdgeBand / 0.35), 0.0, 1.0);
}
// d = shape(q): the caller has it already.
float2 radialBend(float2 q, float d) {
  float2 c = q - float2(uBodyX, 0.0);
  float k = pow(radialRatio(d), uBendCurve) * smoothstep(1.5 * uCssPx, -0.5 * uCssPx, d);
  return -c / max(length(c), 1e-4) * k * uRadial;
}
// Frost after the bend: every tap is bent on its own, and taps outside the glass are left
// out, so the rim keeps its colour.
float3 frostedRadial(float2 q, float dq, float sigma) {
  if (uFrostPre > 0.5) return backdrop(uCenter + q + radialBend(q, dq));
  float turn = turned(q);
  float3 sum = float3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323 + turn;
    float2 t = q + r * float2(cos(a), sin(a));
    // One shape per tap: it masks the tap and bends it.
    float dt = shape(t);
    float w = exp(-0.5 * r * r / (sigma * sigma)) * step(dt, 0.0);
    sum += backdrop(uCenter + t + radialBend(t, dt)) * w;
    total += w;
  }
  if (total > 1e-4) return sum / total;
  return backdrop(uCenter + q + radialBend(q, dq));
}
float3 vivid(float3 c, float s) {
  return max(mix(float3(dot(c, float3(0.2126, 0.7152, 0.0722))), c, s), 0.0);
}

half4 main(float2 px) {
  float2 local = px / uUnit - uCenter;
  float dist = shape(local);

  // Melted into other glass (cohesion), both layers draw one body: each its own side of the line
  // where the two glasses are as near. What the look depends on is shared across the bridge: a
  // neighbour takes r / (1 + sum r) of it, none deep in this glass, half on that line, all of it
  // deep in its own glass. Without neighbours, each is this glass's own.
  float share = 1.0;
  float mine = dist;
  float nearTotal = 1.0;
  float nearT[4];
  float nearD[4];
  for (int i = 0; i < 4; i++) { nearT[i] = 0.0; nearD[i] = 0.0; }
  float scale = 1.0;
  float bevel = uBevel;
  float refract = uRefract;
  float blurShift = uBlurShift;
  float shadowAmount = uShadow;
  float shadowSoft = uShadowSoft;
  float shadowOffset = uShadowOffset;
  float ny = local.y / uHalf.y;
  float nx = (local.x - uBodyX) / uHalf.x;
  float ly = local.y;
  float2 lightDir = uLightDir;
  float3 lineColor = uBorder;
  float lineAlpha = step(1e-4, uBorderWidth) * uBorderAlpha;
  float lineWidth = uBorderWidth;
  float3 mirrorShape = float3(uMirror.z, uReach, uSoft);
  float glowNear = 0.0;
  float lightNear = 0.0;
  float ownLight = 1.0;
  if (uNearCount > 0.0) {
    mine = selfShape(local);
    float nearest = 1e9;
    float sumScale = 1.0;
    float sumBevel = uBevel;
    float sumRefract = uRefract;
    float3 sumShadow = float3(uShadow, uShadowSoft, uShadowOffset);
    float3 sumPlace = float3(ny, nx, ly);
    float2 sumDir = uLightDir;
    float3 sumLine = uBorder * lineAlpha;
    float sumAlpha = lineAlpha;
    float sumWidth = uBorderWidth * lineAlpha;
    float3 sumMirror = mirrorShape;
    float apartAll = 0.0;
    float glowJoined = 0.0;
    float lightJoined = 0.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float d = roundRect(local - uNear[i].xy, uNear[i].zw, uNearShape[i].x);
      nearD[i] = d;
      nearest = min(nearest, d);
      // How far this point has gone over to the neighbour: 0 to 1 across the bridge's softness.
      float t = clamp(0.5 + (mine - d) / max(uNearShape[i].z, 1e-3), 0.0, 1.0);
      nearT[i] = t;
      float r = t / max(1.0 - t, 1e-4);
      nearTotal += r;
      float4 n = uNear[i];
      sumScale += r * uNearShade[i].w;
      sumBevel += r * uNearShape[i].w;
      sumRefract += r * uNearLook[i].x;
      sumShadow += r * uNearShade[i].xyz;
      sumPlace += r * float3((local.y - n.y) / n.w, (local.x - n.x) / n.z, local.y - n.y);
      sumDir += r * float2(cos(uNearLook[i].w), sin(uNearLook[i].w));
      float a = uNearLine[i].w;
      sumLine += r * a * uNearLine[i].rgb;
      sumAlpha += r * a;
      sumWidth += r * a * uNearLook[i].z;
      sumMirror += r * uNearMirror[i].xyz;
      // The light of a press on either glass: shared like the rest while they are apart, and all of
      // it everywhere once they are joined, fading as it goes deeper into this glass.
      float join = uNearPair[i].y * exp(-max(d - mine, 0.0) / max(uHalf.y * uNearFade, 0.5));
      float apart = r * (1.0 - join);
      apartAll += apart;
      float2 gd = (local - uNearGlow[i].xy) / max(uNearGlow[i].z, 1.0);
      float glow = uNearGlow[i].w * exp(-dot(gd, gd));
      float light = uNearLight[i].w * max(1.0 - length(local - uNearLight[i].xy) / max(uNearLight[i].z, 1e-3), 0.0);
      glowNear += apart * glow;
      lightNear += apart * light;
      glowJoined += join * glow;
      lightJoined += join * light;
    }
    float side = mine - nearest;
    share = clamp(0.5 - side / (4.0 * uDevicePx), 0.0, 1.0);
    // Lengths built into the look (in design units) follow the shared design unit.
    scale = sumScale / nearTotal;
    bevel = sumBevel / nearTotal;
    refract = sumRefract / nearTotal;
    blurShift = uBlurShift + log2(max(scale, 1e-3));
    shadowAmount = sumShadow.x / nearTotal;
    shadowSoft = sumShadow.y / nearTotal;
    shadowOffset = sumShadow.z / nearTotal;
    ny = sumPlace.x / nearTotal;
    nx = sumPlace.y / nearTotal;
    ly = sumPlace.z / nearTotal;
    if (dot(sumDir, sumDir) > 1e-6) lightDir = normalize(sumDir);
    lineAlpha = sumAlpha / nearTotal;
    if (sumAlpha > 1e-4) {
      lineColor = sumLine / sumAlpha;
      lineWidth = sumWidth / sumAlpha;
    }
    mirrorShape = sumMirror / nearTotal;
    glowNear = glowNear / nearTotal + glowJoined;
    lightNear = lightNear / nearTotal + lightJoined;
    ownLight = 1.0 - apartAll / nearTotal;
  }

  // Drop shadow: tight + ambient, kept near the glass, faded before the layer's edge.
  // (uShadowFlush: the shadow is whole from the edge on, with no lighter band between it and the glass.)
  float border = min(min(px.x, px.y), min(uSize.x - px.x, uSize.y - px.y));
  float4 outsideCol = float4(0.0);
  if (shadowAmount > 0.0) {
    float vFade = smoothstep(-0.1, 0.9, ny) * 0.92 + 0.08;
    float outside = mix(smoothstep(-4.0 * scale, 14.0 * scale, dist), 1.0, uShadowFlush);
    float near = 1.0 - smoothstep(-6.0 * scale, shadowSoft, caster(local - float2(0.0, shadowOffset)));
    float far = 1.0 - smoothstep(-10.0 * scale, shadowSoft * 1.5, caster(local - float2(0.0, shadowOffset * 1.6)));
    float sh = clamp((near + far) * shadowAmount * vFade * outside, 0.0, 0.85) * smoothstep(0.0, 14.0, border);
    outsideCol = float4(0.0, 0.0, 0.0, 1.0 - dim1(1.0 - sh));
  }

  // Glow: its strength here. It stays inside the glass unless a halo is asked for
  // (uGlowHalo: 1 = around the body, 2 = around the blob; and how much).
  float glowAt = 0.0;
  if (uGlow.w > 0.0) {
    float2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
    glowAt = uGlow.w * exp(-dot(gd, gd));
    if (uGlowHalo.x > 0.5) {
      // Past that edge it brightens the page the same way: the page's own colour at its
      // brightest, laid over just thick enough to lift the surface colour to L^(1 / (1 + halo)).
      float edgeDist = uGlowHalo.x > 1.5 ? roundRect(local - uBlob.xy, uBlob.zw, uBlobShape.x) : bodyRect(local - float2(uBodyX, 0.0), uCorners);
      float halo = glowAt * uGlowHalo.y * exp(-max(edgeDist, 0.0) / 28.0) * smoothstep(0.0, 14.0, border);
      float pageL = max(dot(uSurface, float3(0.2126, 0.7152, 0.0722)), 1e-4);
      float pageMax = max(max(uSurface.r, uSurface.g), uSurface.b);
      float haloCover = clamp((pow(pageL, 1.0 / (1.0 + halo)) / pageL - 1.0) * pageMax / max(1.0 - pageMax, 1e-3), 0.0, 1.0);
      outsideCol = float4(uSurface / max(pageMax, 1e-3) * haloCover, haloCover + outsideCol.a * (1.0 - haloCover));
    }
  }

  // Outside the glass the shadow (and the halo) is the whole pixel.
  float aa = max(uDevicePx * 0.75, 1e-4);
  float mask = 1.0 - smoothstep(-aa, aa, dist);
  // Past the line, the neighbour's own layer draws the body: here only this glass's share of the
  // shadow the two cast together. Along the line the two layers cross-fade over a few px.
  float cover = 1.0;
  if (uNearCount > 0.0) {
    outsideCol *= share;
    float fade = 4.0 * uCssPx;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float s = mine - nearD[i];
      if (uNearPair[i].x > 0.5) cover *= step(s, fade + 2.0 * uDevicePx);
      else cover *= smoothstep(fade, -fade, s);
    }
    if (cover <= 0.0) return half4(outsideCol * (1.0 - mask));
  }
  if (mask <= 0.0) return half4(outsideCol);

  // The lighting belongs to the body. A melted blob takes none of it: its face stays flat, and
  // the light fades out where it begins.
  float lit = 1.0;
  if (uBlobShape.y > 0.0) lit = 1.0 - smoothstep(-2.0, 8.0, bodyRect(local - float2(uBodyX, 0.0), uCorners));
  // A blob with a glass of its own: its tint, frost and bend take over where the light leaves.
  float own = (1.0 - lit) * uBlobLine.z;
  float frostCover = mix(uFrost, uBlobMat.x, own);
  float frostBlur = mix(uFrostBlur, uBlobMat.y, own);
  float bendCurve = mix(uBendCurve, uBlobMat.z, own);
  float edgeBand = mix(uEdgeBand, uBlobMat.w, own);

  // Surface normal from the bevel height field.
  float e = 1.25 * scale;
  float h = heightAt(local, bevel);
  float2 grad = float2(heightAt(local + float2(e, 0.0), bevel) - h, heightAt(local + float2(0.0, e), bevel) - h) / e;
  float3 normal = normalize(float3(-grad * 42.0 * scale, 1.0));
  float depth = clamp(1.0 - h, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.0, bevel * edgeBand, -dist);
  float2 dir = normalize(float2(shape(local + float2(e, 0.0)) - dist, shape(local + float2(0.0, e)) - dist) + 1e-6);

  float3 glass;
  if (uTextured > 0.5 && uBezel.x > 0.0) {
    // Bezel bend (Glisse's optics, MIT). uBezel: the bevel's width, the pull at the very edge
    // (design units), the zoom, and how far apart the colours are read along the pull.
    float fd = field(local);
    float2 way = normalize(float2(field(local + float2(e, 0.0)) - fd, field(local + float2(0.0, e)) - fd) + 1e-6);
    float x = clamp(-dist / uBezel.x, 0.0, 1.0);
    float pull = uBezel.y * (1.0 - sqrt((2.0 - x) * x));
    float2 middle = uCenter + float2(uBodyX, 0.0);
    float2 base = middle + (local - float2(uBodyX, 0.0)) / uBezel.z - way * pull;
    float2 spread = way * pull * uBezel.w;
    // (Read apart by under a fifth of a device px, the colours are one reading.)
    bool split = dot(spread, spread) * uUnit * uUnit >= 0.04;
    if (frostBlur > 0.0) {
      // Frosted: each colour gathers its own patch, where the weight of its readings lies.
      if (split) glass = float3(frosted(base + spread * 0.7778, frostBlur).r, frosted(base, frostBlur).g, frosted(base - spread * 0.7778, frostBlur).b);
      else glass = frosted(base, frostBlur);
    } else if (split) {
      // Seven readings along the bend: red weighted to the far end, blue to the near, green
      // between, each as soft as the readings are apart, so the colours run into each other.
      float wide = max(log2(max(length(spread) * uUnit / 3.0, 1.0)), 0.0);
      float3 a = backdropLod(base + spread, wide);
      float3 b = backdropLod(base + spread * 0.6667, wide);
      float3 c = backdropLod(base + spread * 0.3333, wide);
      float3 d = backdropLod(base, wide);
      float3 f = backdropLod(base - spread * 0.3333, wide);
      float3 g = backdropLod(base - spread * 0.6667, wide);
      float3 k = backdropLod(base - spread, wide);
      glass = float3(
        (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
        (b.g * 0.3333 + c.g * 0.6667 + d.g + f.g * 0.6667 + g.g * 0.3333) / 3.0,
        (f.b * 0.3333 + g.b * 0.6667 + k.b) * 0.5);
    } else {
      glass = backdrop(base);
    }
    if (uSaturation != 1.0) glass = vivid(glass, uSaturation);
  } else if (uTextured > 0.5 && (uRadial.x > 0.0 || uRadial.y > 0.0)) {
    // Radial bend, then frost: a card's rim.
    float ratio = radialRatio(dist);
    float sharpLod = max(uBlurShift, 0.0);
    if (uFrostBlur > 0.0) {
      float3 frost = frostedRadial(local, dist, uFrostBlur * mix(1.0, uFrostEdge, pow(ratio, 1.3)));
      glass = uFrostMix < 1.0 ? mix(bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod), frost, uFrostMix) : frost;
    } else {
      glass = bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod);
    }
    if (uSaturation != 1.0) glass = vivid(glass, uSaturation);
  } else if (uTextured > 0.5) {
    // Refraction: magnify the middle, bend inwards at the rim, split colours slightly.
    // A lens with square corners (uBand > 0) bends deeper than its corner radius. The bend then
    // follows a shape whose corners are at least that round: on the real shape its direction
    // would break along the diagonals. Mask and light keep the real shape.
    float bendEdge = edge;
    float2 bendDir = dir;
    if (uBand > 0.0) {
      float fd = field(local);
      bendDir = normalize(float2(field(local + float2(e, 0.0)) - fd, field(local + float2(0.0, e)) - fd) + 1e-6);
      bendEdge = 1.0 - smoothstep(0.0, uBand, -fd);
    }
    float2 magnified = local / (uMag * h + 1.0);
    float2 bend = -bendDir * refract * pow(bendEdge, bendCurve);
    float split = uDisp * 0.35 * (1.0 - own);
    float lod = max(mix(uBlurCenter, uBlurEdge, pow(bendEdge, 1.3)) + blurShift, 0.0);
    float2 at = uCenter + magnified;
    if (frostBlur > 0.0) {
      // Frosted. The frost hides the colour split, so one bent point is enough; uFrostMix lets
      // the sharp bend show through.
      float3 frost = frosted(at + bend, frostBlur * mix(1.0, uFrostEdge, pow(bendEdge, 1.3)));
      glass = uFrostMix < 1.0 ? mix(bent(at, bend, split, lod), frost, uFrostMix) : frost;
    } else {
      glass = bent(at, bend, split, lod);
    }
    // Vibrancy: what shows through, more (or less) saturated; a blob's own glass has its own.
    float vividness = mix(uSaturation, uBlobLook.w, own);
    if (vividness != 1.0) glass = vivid(glass, vividness);
  } else {
    // Tinted glass: its own colour in the middle, thinning towards the rim.
    glass = mix(uSurface, uColor, 1.0 - edge * uEdgeClear);
  }

  // Top reflection.
  float top = ((1.0 - smoothstep(-0.05, 0.75, ny)) * (1.0 - nx * 0.12) * uTopRefl * 0.6 + uTopBase) * lit;
  float3 topDim = dim3(1.0 - float3(1.0, 1.0, 0.72) * top);
  glass *= topDim;
  float3 seenThrough = glass;

  // Frosted resting state: a still lens is the flat highlight colour.
  glass = mix(glass, mix(uColor, uBlobLook.rgb, own), frostCover * step(0.5, uTextured));
  // Melted into a neighbour, the glass turns into that one's tint or colour across the bridge.
  // Clear glass beside tinted turns all the way by the line, for the tinted side cannot draw
  // what lies behind: that one keeps its own look, and the clear side meets it there.
  float mirrorShare = 1.0;
  if (uNearCount > 0.0) {
    float3 sumLook = glass;
    float sumW = 1.0;
    float sumMirrors = 1.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      bool clearNear = uNearLook[i].y > 0.5;
      float t = clearNear == (uTextured > 0.5) ? nearT[i] : (clearNear ? 0.0 : min(1.0, 2.0 * nearT[i]));
      float w = t / max(1.0 - t, 1e-4);
      float3 look = clearNear ? mix(seenThrough, uNearTint[i].rgb, uNearTint[i].a) : mix(uSurface, uNearTint[i].rgb, 1.0 - edge * uEdgeClear) * topDim;
      sumLook += w * look;
      sumW += w;
      sumMirrors += w * uNearMirror[i].w;
    }
    glass = sumLook / sumW;
    // What it mirrors is shared the same way, and fades out across the bridge, to nothing on the line.
    mirrorShare = sumMirrors / sumW;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      mirrorShare *= 1.0 - 4.0 * nearT[i] * (1.0 - nearT[i]);
    }
  }

  // Inner shading: just inside the rim, a wide band on the left, a deep ring.
  float up = clamp(-dir.y, 0.0, 1.0);
  float right = clamp(dir.x, 0.0, 1.0);
  float left = clamp(-dir.x, 0.0, 1.0);
  float down = clamp(dir.y, 0.0, 1.0);
  float inner = uInner * lit;
  float innerBand = smoothstep(bevel * -0.19, bevel * -0.024, dist);
  glass *= dim1(1.0 - innerBand * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2);
  float deepBand = smoothstep(bevel * -0.73, bevel * -0.13, dist);
  glass *= dim1(1.0 - deepBand * left * inner * 2.0);
  float hxr = (dist + bevel * 0.45) / (bevel * 0.26);
  float ring = exp(-hxr * hxr);
  glass *= dim1(1.0 - ring * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5);

  // Rim light + fresnel; leans towards the light where there is one (uLightMix).
  float fresnel = pow(clamp(1.0 - normal.z, 0.0, 1.0), 6.0);
  float rimW = max(uDevicePx * 1.1, scale) * uRimWidth;
  float rimLine = 1.0 - smoothstep(0.0, rimW * 1.6, abs(dist + rimW * 1.8));
  float fall = exp(-(ly / (30.0 * scale)) * (ly / (30.0 * scale)));
  float studio = right * right * fall * 0.9 + down * down * 0.2 + left * left * 0.55;
  float lightCos = dot(dir, lightDir);
  float facing = clamp(lightCos, 0.0, 1.0);
  float away = clamp(-lightCos, 0.0, 1.0);
  float aimed = facing * facing * 0.9 + away * away * 0.55;
  float lean = uLightMix * 0.4;
  float rimDir = mix(studio, aimed, lean);
  float front = mix(right, facing, lean);
  float back = mix(left, away, lean);
  // What this point of the glass mirrors. The bevel is a curved mirror: its very edge looks far
  // out, the way the rim faces there, and the look shortens with depth, down to nothing at the
  // band's inner end (uMirror.z). Each point gathers a soft patch of the surroundings at three
  // places along its look. What the glass lies on is gathered the same way on the rim's inner
  // side: the mirror shows what differs from that, so a picture the glass lies on is not taken
  // for a neighbour.
  float into = clamp(-dist / max(mirrorShape.x, 1e-3), 0.0, 1.0);
  float look = mirrorShape.y * (1.0 - into);
  float2 rimAt = uCenter + local - dir * dist;
  float2 across = float2(-dir.y, dir.x) * mirrorShape.z * 0.7;
  bool mirrors = uMirror.x + uMirror.y > 0.0 && into < 1.0;
  float inside = min(uHalf.x, uHalf.y);
  float3 seen = float3(0.0);
  float3 under = mirrors ? float3(0.0) : uSurface;
  if (mirrors) {
    for (int i = 0; i < 3; i++) {
      float ahead = look * (0.4 + 0.3 * float(i));
      float2 at = rimAt + dir * ahead;
      float w = i == 0 ? uSeen.x : (i == 1 ? uSeen.y : uSeen.z);
      seen += (aroundAt(at) * 0.4 + aroundAt(at + across) * 0.3 + aroundAt(at - across) * 0.3) * w;
      float2 below = rimAt - dir * min(ahead, inside);
      under += (aroundAt(below) * 0.4 + aroundAt(below + across) * 0.3 + aroundAt(below - across) * 0.3) * w;
    }
  } else {
    seen = uSurface;
  }
  float3 lies = abs(under - uSurface);
  under = mix(uSurface, under, smoothstep(uUnder.x, uUnder.y, max(max(lies.r, lies.g), lies.b)));
  // The light is white where it lands; the far side and the bottom are lit by what bounces back
  // from the surroundings, and take their colour (white from anything dark or grey).
  float seenMax = max(max(seen.r, seen.g), seen.b);
  float3 bounce = mix(float3(1.0), seen / max(seenMax, 1e-3), smoothstep(0.08, 0.5, seenMax) * uBounce.y);
  float3 rimCol = mix(float3(1.0), bounce, down * 0.6);
  rimCol = mix(rimCol, bounce * uBounce.x, back * 0.85);
  glass += rimCol * (rimLine * rimDir * uRim + fresnel * front * uFresnel * step(0.001, uRim)) * lit;

  // Reflection: the rim mirrors what differs from what the glass lies on. A neighbour of another
  // colour shows on the rim that faces it; a darker one dims it a little.
  // (uMirror: on the line, in the band inside it, that band's depth, the dimming. uSeen.w: the gain.)
  float3 differs = (seen - under) * uSeen.w;
  float much = max(max(abs(differs.r), abs(differs.g)), abs(differs.b));
  float3 hue = differs / max(much, 1e-4);
  much = min(much, 1.0);
  // On the rim it is the rim light's own line, no thicker; the band begins inside that line.
  float mirrorBand = pow(1.0 - into, uFall) * uMirror.y * smoothstep(0.0, rimW * 1.8, -dist);
  float mirror = min(lit * max(rimLine * uMirror.x, mirrorBand), 1.0) * much * mirrorShare;
  glass *= 1.0 - max(-hue, 0.0) * mirror * uMirror.w;
  glass += max(clamp(under + hue, 0.0, 1.0) - glass, 0.0) * mirror;

  // Glow: light let in at one point, fading smoothly with distance. It brightens whatever glass
  // is near, a melted blob included, unless the light is kept to the body (uGlowBlob).
  float glassL = max(dot(glass, float3(0.2126, 0.7152, 0.0722)), 1e-4);
  float glowHere = glowAt * mix(uGlowBlob, 1.0, lit);
  if (uNearCount > 0.0) glowHere = glowHere * ownLight + glowNear;
  glass *= pow(glassL, 1.0 / (1.0 + glowHere)) / glassL;

  // Pointer light: white laid over the glass, strongest where the press landed and falling off
  // evenly to nothing at its radius. (uLight: its centre, its radius, how white.)
  float white = uLight.w > 0.0 ? uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0) : 0.0;
  if (uNearCount > 0.0) white = white * ownLight + lightNear;
  if (white > 0.0) glass = mix(glass, float3(1.0), min(white, 1.0));

  // Caustic: warm light gathering inside the bottom edge.
  glass += float3(1.0, 0.92, 0.86) * smoothstep(0.72, 0.98, depth) * down * uCaustic * lit;

  // Bordered body: a flat line just inside the edge.
  glass = mix(glass, lineColor, smoothstep(-lineWidth - aa, -lineWidth + aa, dist) * lineAlpha);
  // An outline on the very edge, over that line: what is left of the line shows just inside it.
  if (uOutlineWidth > 0.0) glass = mix(glass, uOutline.rgb, smoothstep(-uOutlineWidth - aa, -uOutlineWidth + aa, dist) * uOutline.a);
  // The light on a bezel's rim: a line brightest at the very edge and gone 1.22px in, lit from
  // the upper left and, as its echo, the lower right.
  if (uBezelShine > 0.0) {
    float toLight = abs(dir.x + dir.y);
    float along = max(-dist, 0.0) / (1.22 * uCssPx * sqrt(max(1.0, toLight)));
    if (along < 1.0) glass = mix(glass, float3(1.0), uBezelShine * pow(min(1.0, toLight), 1.5) * (1.0 - pow(along, 1.5)));
  }
  // ...and the line of a blob with its own glass, in its own shade.
  glass = mix(glass, float3(uBlobLine.w), smoothstep(-uBlobLine.x - aa, -uBlobLine.x + aa, dist) * uBlobLine.y * own);
  return half4(mix(outsideCol, float4(clamp(glass, 0.0, 1.0), 1.0), mask * cover));
}
"""
