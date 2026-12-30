import { registerOfflineSupport } from './registerOffline';
import './styles.css';
import { createCheckPipeline } from './app/checkPipeline';
import { bindAboutDialog } from './app/bindAboutDialog';
import { createExplorer } from './app/bindExplorer';
import { createXPathPanel } from './app/bindXPath';
import { bindEditor } from './app/bindEditor';
import { bindFormat } from './app/bindFormat';
import { bindRepairReport } from './app/bindRepairReport';
import { bindLifecycle } from './app/bindLifecycle';
import { bindSaveDialog } from './app/bindSaveDialog';
import { bindSideTabs } from './app/bindSideTabs';
import { bindTabEvents } from './app/bindTabEvents';
import { bindToolbar } from './app/bindToolbar';
import { createAnalysisScheduling } from './app/analysisScheduling';
import { createAppContext } from './app/context';
import { createTabActions } from './app/tabActions';
import { createView } from './app/view';
import { bindDtdDialog } from './app/bindDtdDialog';
import { bindSchematronDialog } from './app/bindSchematronDialog';
import { createSchematronValidation } from './app/schematronValidation';
import { bindXsdDialog } from './app/bindXsdDialog';
import { bindXsltDialog } from './app/bindXsltDialog';
import { createDtdValidation } from './app/dtdValidation';
import { createSaveProject } from './app/saveProject';
import { createXsdValidation } from './app/xsdValidation';
import { createXsltTransform } from './app/xsltTransform';
import { createDiffDialog } from './app/diffDialog';
import { createDiagramDialog } from './app/diagramDialog';
import { createExplorerDialog } from './app/explorerDialog';
import { createSchemaRefDialog } from './app/schemaRefDialog';
import { createProjectSearch } from './app/projectSearch';
import { createBraceglassHandoff } from './app/braceglassHandoff';

function mountApp(): void {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }

  const ctx = createAppContext();
  root.replaceChildren(ctx.dom.workbench);

  Object.assign(
    ctx.actions,
    createView(ctx),
    createAnalysisScheduling(ctx),
    createCheckPipeline(ctx),
    createTabActions(ctx),
    createXsdValidation(ctx),
    createDtdValidation(ctx),
    createSchematronValidation(ctx),
    createXsltTransform(ctx),
    createDiffDialog(ctx),
    createDiagramDialog(ctx),
    createExplorerDialog(ctx),
    createSchemaRefDialog(ctx),
    createProjectSearch(ctx),
    createExplorer(ctx),
    createSaveProject(ctx),
    createXPathPanel(ctx),
    createBraceglassHandoff(ctx),
  );

  bindEditor(ctx);
  bindSideTabs(ctx);
  bindLifecycle(ctx);
  bindTabEvents(ctx);
  bindToolbar(ctx);
  bindFormat(ctx);
  bindRepairReport(ctx);
  bindSaveDialog(ctx);
  bindAboutDialog(ctx);
  bindXsdDialog(ctx);
  bindDtdDialog(ctx);
  bindSchematronDialog(ctx);
  bindXsltDialog(ctx);

  ctx.actions.applyLocale();
}

registerOfflineSupport();
mountApp();
