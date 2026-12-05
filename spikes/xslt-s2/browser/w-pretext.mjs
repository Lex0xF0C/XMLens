import { makeLibxsltEngine } from '../engines/libxslt.mjs';
import { install } from './worker-body.mjs';
install(
  makeLibxsltEngine(
    '@pretextbook/libxslt-wasm 0.1.1',
    () => import('@pretextbook/libxslt-wasm'),
    () => import('@pretextbook/libxslt-wasm/exslt'),
    { guard: new URLSearchParams(self.location.search).get('noguard') !== '1' },
  ),
);
