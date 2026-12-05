// Re-exports the core XPath internals the prototype needs (bundled by run.mjs; not public API).
export { buildXmlTree } from '../../packages/core/src/xpath/xmlTree';
export {
  evaluateParsed,
  isNodeSet,
  toBoolean,
  toStringValue,
} from '../../packages/core/src/xpath/xpath1Eval';
