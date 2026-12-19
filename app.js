import { isSupabaseConfigured, supabaseConfig } from './config/supabase.js';
import { appMetadata } from './config/appMetadata.js';
import { authRedirectUrl, getCurrentSession, hasPasswordRecoveryIntent, login, logout, onAuthStateChange, recoveryCallbackError, register, requestPasswordReset, updatePassword } from './services/authService.js';
import { scanPrintedDetails } from './services/ocrService.js';
import { downloadExpenseDetailedReport, downloadSelectedReceipts } from './services/exportService.js';
import { findBest, optimizationStrategies, toCents } from './services/optimizationService.js';
import * as receiptService from './services/receiptService.js';
import * as monthlyFilingService from './services/monthlyFilingService.js';
import * as sharedStoreService from './services/sharedStoreService.js';
import { renderApplicationIdentity, renderApplicationName } from './ui/appIdentity.js';
import { createAuthPanel } from './ui/authPanel.js';
import { createConfirmationDialog } from './ui/confirmationDialog.js';
import { createModalFocus } from './ui/modalFocus.js';
import { createMonthlyExportReview } from './ui/monthlyExportReview.js';
import { formatMonthlyFilingCents } from './ui/monthlyFilingUi.js';
import { createNavigationController, receiptRoutes } from './ui/navigationController.js';
import { createReceiptUi } from './ui/receiptUi.js';
import { createMonthlyFilingUi } from './ui/monthlyFilingUi.js';
import { createQuickOptimizerUi } from './ui/quickOptimizerUi.js';
import { createApplicationWorkspaces } from './ui/applicationWorkspaces.js';
import { initStudio } from './ui/studio.js';
import { createThemeController } from './ui/themeController.js';

const elements = {
  transferDialog: document.querySelector('#transferDialog'), transferSelected: document.querySelector('#transferSelected'),
  manualTransferSelected: document.querySelector('#manualTransferSelected'),
  list: document.querySelector('#receiptList'), template: document.querySelector('#receiptTemplate'), target: document.querySelector('#targetAmount'),
  calculate: document.querySelector('#calculate'), optimizationStrategy: document.querySelector('#optimizationStrategy'), optimizationStrategyHelper: document.querySelector('#optimizationStrategyHelper'), saveDraft: document.querySelector('#saveDraft'),
  clearAll: document.querySelector('#clearAll'), receiptCount: document.querySelector('#receiptCount'), receiptStatusFilter: document.querySelector('#receiptStatusFilter'), encodingAmountCompartment: document.querySelector('#encodingAmountCompartment'), availableTotal: document.querySelector('#availableTotal'), availableCount: document.querySelector('#availableCount'), encodingUnsavedIndicator: document.querySelector('#encodingUnsavedIndicator'),
  encodingSearch: document.querySelector('#encodingSearch'), clearEncodingSearch: document.querySelector('#clearEncodingSearch'), encodingMoreFilters: document.querySelector('#encodingMoreFilters'),
  encodingFilterToggleLabel: document.querySelector('#encodingFilterToggleLabel'), encodingFilterActiveCount: document.querySelector('#encodingFilterActiveCount'), encodingFilterStatus: document.querySelector('#encodingFilterStatus'),
  encodingSource: document.querySelector('#encodingSource'), encodingSender: document.querySelector('#encodingSender'), encodingSenderField: document.querySelector('#encodingSenderField'),
  encodingStoreFilter: document.querySelector('#encodingStoreFilter'), encodingStartDate: document.querySelector('#encodingStartDate'), encodingEndDate: document.querySelector('#encodingEndDate'), encodingMinAmount: document.querySelector('#encodingMinAmount'), encodingMaxAmount: document.querySelector('#encodingMaxAmount'),
  encodingExpenseAccountFilter: document.querySelector('#encodingExpenseAccountFilter'), encodingClassificationFilter: document.querySelector('#encodingClassificationFilter'), encodingHoldFilter: document.querySelector('#encodingHoldFilter'), encodingResultCount: document.querySelector('#encodingResultCount'), encodingRangeValidation: document.querySelector('#encodingRangeValidation'),
  clearEncodingFilters: document.querySelector('#clearEncodingFilters'),
  encodingUnsavedText: document.querySelector('#encodingUnsavedText'), encodingFilterNotice: document.querySelector('#encodingFilterNotice'), encodingFilterNoticeText: document.querySelector('#encodingFilterNoticeText'), showAllAmounts: document.querySelector('#showAllAmounts'), expandAllReceipts: document.querySelector('#expandAllReceipts'), collapseAllReceipts: document.querySelector('#collapseAllReceipts'), resultTitle: document.querySelector('#resultTitle'),
  resultAmount: document.querySelector('#resultAmount'), difference: document.querySelector('#difference'), optimizationUnsavedNotice: document.querySelector('#optimizationUnsavedNotice'), keptReceipts: document.querySelector('#keptReceipts'),
  optimizationResultSummary: document.querySelector('#optimizationResultSummary'), summaryTarget: document.querySelector('#summaryTarget'), summaryMatched: document.querySelector('#summaryMatched'), summaryDifference: document.querySelector('#summaryDifference'), summaryReceiptCount: document.querySelector('#summaryReceiptCount'), summaryStrategy: document.querySelector('#summaryStrategy'),
  adminContent: document.querySelector('#adminContent'), encodingWorkspace: document.querySelector('#encodingWorkspace'), optimizationWorkspace: document.querySelector('#optimizationWorkspace'),
  encodingTab: document.querySelector('#encodingTab'), optimizationTab: document.querySelector('#optimizationTab'), floatingAdd: document.querySelector('#floatingAddReceipt'), calculationProgress: document.querySelector('#calculationProgress'), calculationProgressText: document.querySelector('#calculationProgressText'), calculationProgressBar: document.querySelector('#calculationProgressBar'), cancelCalculation: document.querySelector('#cancelCalculation'),
  optimizationList: document.querySelector('#optimizationReceiptList'), optimizationTemplate: document.querySelector('#optimizationReceiptTemplate'),
  optimizationSearch: document.querySelector('#optimizationSearch'), clearOptimizationSearch: document.querySelector('#clearOptimizationSearch'),
  optimizationSource: document.querySelector('#optimizationSource'), optimizationSender: document.querySelector('#optimizationSender'), optimizationSenderField: document.querySelector('#optimizationSenderField'),
  optimizationStoreFilter: document.querySelector('#optimizationStoreFilter'), optimizationStartDate: document.querySelector('#optimizationStartDate'), optimizationEndDate: document.querySelector('#optimizationEndDate'),
  optimizationMinAmount: document.querySelector('#optimizationMinAmount'), optimizationMaxAmount: document.querySelector('#optimizationMaxAmount'), optimizationSort: document.querySelector('#optimizationSort'),
  clearOptimizationFilters: document.querySelector('#clearOptimizationFilters'), optimizationResultCount: document.querySelector('#optimizationResultCount'), optimizationFilterStatus: document.querySelector('#optimizationFilterStatus'),
  optimizationRangeValidation: document.querySelector('#optimizationRangeValidation'), optimizationHiddenSelected: document.querySelector('#optimizationHiddenSelected'), exportSelected: document.querySelector('#exportSelected'),
  editModal: document.querySelector('#editReceiptModal'), editModalBackdrop: document.querySelector('#editModalBackdrop'), editForm: document.querySelector('#editReceiptForm'),
  closeEditModal: document.querySelector('#closeEditModal'), cancelEditModal: document.querySelector('#cancelEditModal'), editAmount: document.querySelector('#editAmount'),
  editReceiptDate: document.querySelector('#editReceiptDate'), editVat: document.querySelector('#editVat'), editInvoice: document.querySelector('#editInvoice'),
  editStore: document.querySelector('#editStore'), editAddress: document.querySelector('#editAddress'), editTin: document.querySelector('#editTin'),
  exportConfirmModal: document.querySelector('#exportConfirmModal'), exportConfirmBackdrop: document.querySelector('#exportConfirmBackdrop'), exportConfirmMessage: document.querySelector('#exportConfirmMessage'), confirmExport: document.querySelector('#confirmExport'), cancelExport: document.querySelector('#cancelExport'), exportReviewList: document.querySelector('#exportReviewList'), exportReviewCount: document.querySelector('#exportReviewCount'), exportReviewTotal: document.querySelector('#exportReviewTotal'), exportReviewNoAmountGroup: document.querySelector('#exportReviewNoAmountGroup'), exportReviewNoAmount: document.querySelector('#exportReviewNoAmount'), exportReviewAck: document.querySelector('#exportReviewAck'), exportReviewAckText: document.querySelector('#exportReviewAckText'), exportReviewAckInput: document.querySelector('#exportReviewAckInput'), exportReviewAnnouncer: document.querySelector('#exportReviewAnnouncer'), exportReviewReadiness: document.querySelector('#exportReviewReadiness'), exportReviewReset: document.querySelector('#exportReviewReset'), exportGoToEncoding: document.querySelector('#exportGoToEncoding'), saveProgress: document.querySelector('#saveProgress'), saveProgressText: document.querySelector('#saveProgressText'), saveProgressLive: document.querySelector('#saveProgressLive'), barExpandAllReceipts: document.querySelector('#barExpandAllReceipts'), barCollapseAllReceipts: document.querySelector('#barCollapseAllReceipts'), exportModeBestMatch: document.querySelector('#exportModeBestMatch'), exportModeManual: document.querySelector('#exportModeManual'), optimizationHeading: document.querySelector('#optimizationWorkspace h1'), bestMatchCard: document.querySelector('.target-card'), bestMatchResult: document.querySelector('.result-panel'), manualPanel: document.querySelector('#manualPanel'), manualSelectedCount: document.querySelector('#manualSelectedCount'), manualSelectedTotal: document.querySelector('#manualSelectedTotal'), manualNoAmountGroup: document.querySelector('#manualNoAmountGroup'), manualNoAmount: document.querySelector('#manualNoAmount'), manualHiddenGroup: document.querySelector('#manualHiddenGroup'), manualHidden: document.querySelector('#manualHidden'), manualSelectShown: document.querySelector('#manualSelectShown'), manualClearSelection: document.querySelector('#manualClearSelection'), manualExportSelected: document.querySelector('#manualExportSelected'), manualGoToEncoding: document.querySelector('#manualGoToEncoding'), manualFeedback: document.querySelector('#manualFeedback'),
  confirmationModal: document.querySelector('#confirmationModal'), confirmationBackdrop: document.querySelector('#confirmationBackdrop'), confirmationTitle: document.querySelector('#confirmationTitle'), confirmationMessage: document.querySelector('#confirmationMessage'), confirmationConfirm: document.querySelector('#confirmationConfirm'), confirmationCancel: document.querySelector('#confirmationCancel'),
  encodingFeedback: document.querySelector('#encodingFeedback'), editFeedback: document.querySelector('#editFeedback'), sessionFeedback: document.querySelector('#sessionFeedback'),
  themePreference: document.querySelector('#themePreference'), authThemePreference: document.querySelector('#authThemePreference'), authVersion: document.querySelector('#authVersion'), appVersion: document.querySelector('#appVersion'), receiptWorkspaceSwitcher: document.querySelector('#receiptWorkspaceSwitcher'), receiptStatusControl: document.querySelector('#receiptStatusControl')
  , monthlyFilingWorkspace: document.querySelector('#monthlyFilingWorkspace'), monthlyFilingList: document.querySelector('#monthlyFilingList'), monthlyFilingTemplate: document.querySelector('#monthlyFilingReceiptTemplate'), monthlyFilingAdd: document.querySelector('#monthlyFilingAdd'), monthlyFilingSave: document.querySelector('#monthlyFilingSave'), monthlyFilingExportActive: document.querySelector('#monthlyFilingExportActive'), monthlyFilingClear: document.querySelector('#monthlyFilingClear'), monthlyFilingFeedback: document.querySelector('#monthlyFilingFeedback')
};

const navigationElements = {
  content: document.querySelector('.application-content'), menuButton: document.querySelector('#navigationMenuButton'), drawer: document.querySelector('#navigationDrawer'), drawerBackdrop: document.querySelector('#navigationDrawerBackdrop'),
  receiptsNav: document.querySelector('#receiptsNavigationItem'), monthlyNav: document.querySelector('#monthlyFilingNavigationItem'), quickNav: document.querySelector('#quickOptimizerNavigationItem'), encodingTab: elements.encodingTab, optimizationTab: elements.optimizationTab
};

const authElements = {
  authView: document.querySelector('#authView'), appView: document.querySelector('#appView'), loginForm: document.querySelector('#loginForm'),
  registerForm: document.querySelector('#registerForm'), loginEmail: document.querySelector('#loginEmail'), loginPassword: document.querySelector('#loginPassword'),
  registerEmail: document.querySelector('#registerEmail'), registerPassword: document.querySelector('#registerPassword'), registerConfirmPassword: document.querySelector('#registerConfirmPassword'),
  showRegister: document.querySelector('#showRegister'), showLogin: document.querySelector('#showLogin'), showReset: document.querySelector('#showReset'), backToLogin: document.querySelector('#backToLogin'), backFromRecovery: document.querySelector('#backFromRecovery'), authMessage: document.querySelector('#authMessage'),
  resetForm: document.querySelector('#resetForm'), resetEmail: document.querySelector('#resetEmail'), recoveryForm: document.querySelector('#recoveryForm'), recoveryPassword: document.querySelector('#recoveryPassword'), recoveryConfirmPassword: document.querySelector('#recoveryConfirmPassword'),
  userEmail: document.querySelector('#userEmail'), logout: document.querySelector('#logout')
};

void supabaseConfig;
const modalFocus = createModalFocus();
const confirmationDialog = createConfirmationDialog({ modal: elements.confirmationModal, backdrop: elements.confirmationBackdrop, title: elements.confirmationTitle, message: elements.confirmationMessage, confirmButton: elements.confirmationConfirm, cancelButton: elements.confirmationCancel, modalFocus });
const studio = initStudio();
const receiptUi = createReceiptUi({ studio, elements, findBest, optimizationStrategies, toCents, scanPrintedDetails, downloadSelectedReceipts, receiptService, sharedStoreService, confirmAction: confirmationDialog.confirm, modalFocus });
const monthlyExportReview = createMonthlyExportReview({
  modal: document.querySelector('#monthlyExportReviewModal'), backdrop: document.querySelector('#monthlyExportReviewBackdrop'), message: document.querySelector('#monthlyExportReviewMessage'), list: document.querySelector('#monthlyExportReviewList'), announcer: document.querySelector('#monthlyExportReviewAnnouncer'),
  summary: { count: document.querySelector('#monthlyExportReviewCount'), total: document.querySelector('#monthlyExportReviewTotal'), noAmountGroup: document.querySelector('#monthlyExportReviewNoAmountGroup'), noAmount: document.querySelector('#monthlyExportReviewNoAmount') },
  readiness: document.querySelector('#monthlyExportReviewReadiness'), resetButton: document.querySelector('#monthlyExportReviewReset'), confirmButton: document.querySelector('#monthlyExportReviewConfirm'), cancelButton: document.querySelector('#monthlyExportReviewCancel'), modalFocus, format: formatMonthlyFilingCents
});
const monthlyFilingUi = createMonthlyFilingUi({ exportReview: monthlyExportReview, elements: { workspace: elements.monthlyFilingWorkspace, list: elements.monthlyFilingList, template: elements.monthlyFilingTemplate, activeTab: document.querySelector('#monthlyFilingActiveTab'), archivedTab: document.querySelector('#monthlyFilingArchivedTab'), activeActions: document.querySelector('#monthlyFilingActiveActions'), archivedActions: document.querySelector('#monthlyFilingArchivedActions'), exportHelper: document.querySelector('#monthlyFilingExportHelper'), add: elements.monthlyFilingAdd, save: elements.monthlyFilingSave, exportActive: elements.monthlyFilingExportActive, clearArchived: document.querySelector('#monthlyFilingClearArchived'), clearAll: elements.monthlyFilingClear, feedback: elements.monthlyFilingFeedback, unsavedNote: document.querySelector('#monthlyUnsavedNote'), saveState: document.querySelector('#monthlySaveState'), activeTotal: document.querySelector('#monthlyActiveTotal'), activeTotalMain: document.querySelector('#monthlyActiveTotalMain'), activeTotalDetail: document.querySelector('#monthlyActiveTotalDetail') }, monthlyFilingService, sharedStoreService, downloadExpenseDetailedReport, confirmAction: confirmationDialog.confirm });
const quickOptimizerUi = createQuickOptimizerUi({ root: document.querySelector('#quickOptimizerWorkspace') });
const applicationWorkspaces = createApplicationWorkspaces({ receiptUi, monthlyFilingUi, quickOptimizerUi });
const navigationController = createNavigationController({ elements: navigationElements, onRoute: applicationWorkspaces.renderRoute });
const themeController = createThemeController({ selects: [elements.themePreference, elements.authThemePreference] });
const authPanel = createAuthPanel(authElements, {
  // Leaving the application (logout, expired session, recovery) must never leave the phone drawer's inert/scroll-lock state behind.
  onShow: () => navigationController.setDrawer(false),
  onLogin: login,
  onRegister: (email, password) => register(email, password, authRedirectUrl('signup')),
  onPasswordReset: email => requestPasswordReset(email, authRedirectUrl('recovery')),
  onUpdatePassword: async password => { await updatePassword(password); recoveryCompleted = true; await logout(); }
});
let activeUserId;
let activatingUserId;
// Advanced by every new activation, sign-out, recovery event and missing session. An activation that started under an earlier value is stale: after each await it
// stops, so it can never load another module, start navigation, or mark itself (or any account) active once the account has changed (Issue #27, AUTH-10).
let activationEpoch = 0;
// A confirmation prompt belongs to the account that opened it: it is dismissed when that account ends or changes.
const endAccountPrompts = () => confirmationDialog.close(false);
let recoveryMode = hasPasswordRecoveryIntent();
let recoverySessionEstablished = false;
let recoveryCompleted = false;
const clearRecoveryUrl = () => {
  const url = new URL(window.location.href);
  ['auth', 'type', 'error', 'error_code', 'error_description'].forEach(parameter => url.searchParams.delete(parameter));
  url.hash = '';
  window.history.replaceState({}, document.title, url);
};

async function showAuthenticatedUser(user) {
  // The latest request decides. While another account's activation is pending, the account that was active before it no longer counts as "already active":
  // an A, B, A sequence must start a fresh A activation and end the held B one, while a redundant event for the account being activated stays ignored.
  if ((activatingUserId ?? activeUserId) === user.id) return;
  const epoch = ++activationEpoch;
  const current = () => epoch === activationEpoch;
  activeUserId = undefined; // this activation replaces the previous account's controller sessions, so no account is active until it completes
  endAccountPrompts();
  monthlyFilingUi.clearForLogout(); // a new activation ends the previous account's Monthly Filing session and screen at once, before any slow load can leave them visible
  applicationWorkspaces.setUser(user.id);
  activatingUserId = user.id;
  try {
    authPanel.hide();
    authElements.userEmail.textContent = user.email;
    studio.displayIdentity?.(user);
    await receiptUi.loadForUser(user);
    if (!current()) return;
    await monthlyFilingUi.loadForUser(user);
    if (!current()) return;
    await receiptUi.importLegacyDraft(user);
    if (!current()) return;
    navigationController.start({ fallbackRoute: receiptUi.consumeLegacyWorkspace() === 'optimization' ? receiptRoutes.optimization : receiptRoutes.encoding });
    activeUserId = user.id;
  } catch (error) {
    if (current()) throw error; // a failure of an ended activation is inert
  } finally { if (current()) activatingUserId = undefined; }
}

async function handleAuthState(event, nextSession) {
  if (event === 'PASSWORD_RECOVERY') {
    activationEpoch += 1; activeUserId = undefined; activatingUserId = undefined; endAccountPrompts();
    receiptUi.clearForLogout(); // recovery ends every controller session: pending loads, saves, exports and open dialogs of the account that was signed in
    monthlyFilingUi.clearForLogout();
    applicationWorkspaces.clearForLogout();
    recoveryMode = true;
    recoverySessionEstablished = Boolean(nextSession?.user);
    if (recoverySessionEstablished) authPanel.showRecovery();
    else authPanel.showRecoveryUnavailable(recoveryCallbackError() || undefined);
    clearRecoveryUrl();
    return;
  }
  if (recoveryMode && event !== 'SIGNED_OUT') return;
  if (event === 'SIGNED_OUT') {
    activationEpoch += 1; endAccountPrompts();
    activeUserId = undefined;
    activatingUserId = undefined;
    receiptUi.clearForLogout();
    monthlyFilingUi.clearForLogout();
    applicationWorkspaces.clearForLogout();
    const message = recoveryCompleted ? 'Password updated. Sign in with your new password.' : '';
    recoveryCompleted = false;
    recoveryMode = false;
    recoverySessionEstablished = false;
    authPanel.show(message, { clearPasswords: true });
    return;
  }
  if (nextSession?.user) await showAuthenticatedUser(nextSession.user);
  else {
    activationEpoch += 1; endAccountPrompts();
    activeUserId = undefined;
    activatingUserId = undefined;
    receiptUi.clearForLogout();
    monthlyFilingUi.clearForLogout();
    applicationWorkspaces.clearForLogout();
    authPanel.show();
  }
}

authElements.logout.addEventListener('click', async () => {
  try { await logout(); applicationWorkspaces.clearForLogout(); } catch (error) { elements.sessionFeedback.textContent = `Could not sign out: ${error.message}`; }
});

async function start() {
  renderApplicationName(document, appMetadata);
  renderApplicationIdentity([elements.authVersion, elements.appVersion], appMetadata);
  themeController.restore();
  receiptUi.start();
  monthlyExportReview.start();
  monthlyFilingUi.start();
  if (!isSupabaseConfigured()) {
    applicationWorkspaces.clearForLogout();
    authPanel.show();
    authPanel.setMessage('Supabase configuration is required before sign-in can be used.');
    return;
  }
  await onAuthStateChange((event, nextSession) => { void handleAuthState(event, nextSession); });
  // Any sign-in, sign-out or recovery event that arrives while this lookup is pending is newer than its answer, which is then stale and applied to nothing.
  const startupEpoch = activationEpoch;
  const session = await getCurrentSession();
  if (recoveryMode) {
    await new Promise(resolve => window.setTimeout(resolve, 0));
    const error = recoveryCallbackError();
    if (recoverySessionEstablished) authPanel.showRecovery();
    else { authPanel.showRecoveryUnavailable(error || undefined); clearRecoveryUrl(); }
  } else if (startupEpoch !== activationEpoch) return;
  else if (session?.user) await showAuthenticatedUser(session.user);
  else { applicationWorkspaces.clearForLogout(); authPanel.show(); }
}

start().catch(error => { applicationWorkspaces.clearForLogout(); authPanel.show(); authPanel.setMessage(error.message || 'Could not start the application.'); });
