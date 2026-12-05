// xsltjs 1.0.1 (pure JS, MIT) behind the spike adapter. All resource access goes through the
// `files` snapshot: `loader` (async, include/import) and `documentLoader` (sync, document()).
import { XSLT } from 'xsltjs';

const dec = new TextDecoder('utf-8');

export const xsltjsEngine = {
  name: 'xsltjs 1.0.1',
  async init() {},
  async transform({ xml, xsl, files, params, log, refused }) {
    const lookup = (uri) => {
      const bytes = files.get(uri);
      if (bytes === undefined) {
        refused.push(uri);
        throw new Error(`not in ResourceBundle: ${uri}`);
      }
      return dec.decode(bytes);
    };
    const output = await XSLT.process(xml, xsl, params, {
      inputURL: 'project:/input.xml',
      transformURL: 'project:/main.xsl',
      loader: async (uri) => lookup(uri),
      documentLoader: (uri) => lookup(uri),
      onMessage: (text, terminate) => {
        log(text);
        if (terminate) throw new Error(`xsl:message terminate: ${text}`);
      },
      logger: { debug() {}, warn() {}, error() {}, log() {}, info() {} },
    });
    return { output };
  },
};
