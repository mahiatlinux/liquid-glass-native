import { registerRootComponent } from 'expo';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import Gallery from './Gallery';

registerRootComponent(() => (
  <SafeAreaProvider>
    <Gallery />
  </SafeAreaProvider>
));
