/** Types shared by the Project Explorer and the features that work against the current Project. */
import type { ProjectFileSystem, ProjectManifest } from '@xmlens/project';

/** Snapshot of the Project that is currently selected in the explorer. */
export interface ProjectContext {
  readonly projectId: string;
  readonly projectName: string;
  readonly fs: ProjectFileSystem;
  readonly manifest: ProjectManifest;
  /** Normalized Project paths of every stored file (manifest included). */
  readonly paths: readonly string[];
}

/** Links an editor tab to the Project file it was opened from or last saved to. */
export interface ProjectBinding {
  readonly projectId: string;
  readonly path: string;
  /** Storage version of the bytes this tab last read or wrote (for `ifVersion` conflicts). */
  readonly version: string;
}
