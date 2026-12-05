import type { ReadZipResult, ZipInputFile } from '@xmlens/project';

/** Versioned RPC envelope for the ZIP worker (read = import, write = export). */
export const ZIP_PROTOCOL_VERSION = 1 as const;

export type ZipRequest =
  | {
      readonly protocolVersion: typeof ZIP_PROTOCOL_VERSION;
      readonly id: number;
      readonly type: 'readZip';
      readonly payload: { readonly bytes: Uint8Array };
    }
  | {
      readonly protocolVersion: typeof ZIP_PROTOCOL_VERSION;
      readonly id: number;
      readonly type: 'writeZip';
      readonly payload: { readonly files: readonly ZipInputFile[] };
    };

export type ZipResponse =
  | {
      readonly protocolVersion: typeof ZIP_PROTOCOL_VERSION;
      readonly id: number;
      readonly ok: true;
      readonly type: 'readZip';
      readonly result: ReadZipResult;
    }
  | {
      readonly protocolVersion: typeof ZIP_PROTOCOL_VERSION;
      readonly id: number;
      readonly ok: true;
      readonly type: 'writeZip';
      readonly bytes: Uint8Array;
    }
  | {
      readonly protocolVersion: typeof ZIP_PROTOCOL_VERSION;
      readonly id: number;
      readonly ok: false;
      readonly error: { readonly code: string; readonly message: string };
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isZipRequest(value: unknown): value is ZipRequest {
  if (!isRecord(value) || value['protocolVersion'] !== ZIP_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !isRecord(value['payload'])) {
    return false;
  }
  if (value['type'] === 'readZip') {
    return value['payload']['bytes'] instanceof Uint8Array;
  }
  if (value['type'] === 'writeZip') {
    const files = value['payload']['files'];
    return (
      Array.isArray(files) &&
      files.every(
        (f) => isRecord(f) && typeof f['path'] === 'string' && f['bytes'] instanceof Uint8Array,
      )
    );
  }
  return false;
}

export function isZipResponse(value: unknown): value is ZipResponse {
  return (
    isRecord(value) &&
    value['protocolVersion'] === ZIP_PROTOCOL_VERSION &&
    typeof value['id'] === 'number' &&
    typeof value['ok'] === 'boolean'
  );
}
