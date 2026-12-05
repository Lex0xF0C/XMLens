import { makeLibxsltEngine } from '../engines/libxslt.mjs';
import { install } from './worker-body.mjs';
install(
  makeLibxsltEngine(
    'libxslt-wasm 0.0.20',
    () => import('libxslt-wasm'),
    () => import('libxslt-wasm/exslt'),
    { guard: new URLSearchParams(self.location.search).get('noguard') !== '1' },
  ),
);
