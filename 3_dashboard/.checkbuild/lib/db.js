"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ADMIN_DAILY_CLICK_DAYS = exports.AUTO_BLOCKS_BEFORE_FOREVER = exports.ProfileLinkConflictError = exports.PRIORITY_EXHAUSTED_REASON = exports.DEFAULT_PRIORITY_SERVE = exports.GENRE_RULE_KEYS = exports.DEFAULT_REVIVE_RULE = exports.RETIRE_COUNT_FLOOR = exports.MIN_AGE_CEILING = exports.MIN_AGE_FLOOR = exports.LINK_PACE_BREAK_MS = exports.pool = void 0;
exports.ensureClickedTable = ensureClickedTable;
exports.getClickedUrls = getClickedUrls;
exports.ensureValidityTable = ensureValidityTable;
exports.setUserValid = setUserValid;
exports.clearUserValidity = clearUserValidity;
exports.deleteUserValidity = deleteUserValidity;
exports.isUserVerified = isUserVerified;
exports.getUserValidity = getUserValidity;
exports.getAllUserValidity = getAllUserValidity;
exports.getTiktokVerifyList = getTiktokVerifyList;
exports.recordLinkPace = recordLinkPace;
exports.getUserLinkPace = getUserLinkPace;
exports.getUserClicks = getUserClicks;
exports.removeAllUserClicks = removeAllUserClicks;
exports.ensureVerifyLinkTable = ensureVerifyLinkTable;
exports.addExtraChannel = addExtraChannel;
exports.removeExtraChannel = removeExtraChannel;
exports.getExtraChannels = getExtraChannels;
exports.saveVerifyLinks = saveVerifyLinks;
exports.getVerifyLinks = getVerifyLinks;
exports.getVerifyLinksByUrls = getVerifyLinksByUrls;
exports.getVerifyPlatformCounts = getVerifyPlatformCounts;
exports.getVerifyGenreCounts = getVerifyGenreCounts;
exports.getVerifyAccounts = getVerifyAccounts;
exports.getVerifyLinksByAccount = getVerifyLinksByAccount;
exports.getVerifyLinksByAccounts = getVerifyLinksByAccounts;
exports.deleteVerifyLinks = deleteVerifyLinks;
exports.getAllVerifyLinkUrls = getAllVerifyLinkUrls;
exports.getVerifyLinkUrlsAmong = getVerifyLinkUrlsAmong;
exports.getVerifyLinkGenres = getVerifyLinkGenres;
exports.clearVerifyLinks = clearVerifyLinks;
exports.ensureTiktokVerifyTable = ensureTiktokVerifyTable;
exports.getTiktokVerification = getTiktokVerification;
exports.saveTiktokVerification = saveTiktokVerification;
exports.getTiktokVerifications = getTiktokVerifications;
exports.getVerifyVideoUrl = getVerifyVideoUrl;
exports.getMinAccountAgeDays = getMinAccountAgeDays;
exports.setMinAccountAgeDays = setMinAccountAgeDays;
exports.setVerifyVideoUrl = setVerifyVideoUrl;
exports.ensureSnapshotTable = ensureSnapshotTable;
exports.saveUserSnapshot = saveUserSnapshot;
exports.getLatestSnapshotByUser = getLatestSnapshotByUser;
exports.getUserSnapshots = getUserSnapshots;
exports.getUserSnapshot = getUserSnapshot;
exports.getRetiredUrls = getRetiredUrls;
exports.getClickCountsByUrl = getClickCountsByUrl;
exports.getRetiringClickCounts = getRetiringClickCounts;
exports.getClickScanByUrl = getClickScanByUrl;
exports.getProductCommentCounts = getProductCommentCounts;
exports.getProductCommentsForUrls = getProductCommentsForUrls;
exports.getScanCountsByPlatform = getScanCountsByPlatform;
exports.getClickCountsByUrlForProduct = getClickCountsByUrlForProduct;
exports.getClickCountsByProductAndUrl = getClickCountsByProductAndUrl;
exports.addUnrelatedLink = addUnrelatedLink;
exports.removeUserClick = removeUserClick;
exports.getUnrelatedUrls = getUnrelatedUrls;
exports.clearUnrelatedLink = clearUnrelatedLink;
exports.blockLink = blockLink;
exports.blockLinks = blockLinks;
exports.getBlockedInstagramOwners = getBlockedInstagramOwners;
exports.unblockLink = unblockLink;
exports.getScanCoverage = getScanCoverage;
exports.startScanRun = startScanRun;
exports.getScanRunUrls = getScanRunUrls;
exports.getScanRunUrlsTopUp = getScanRunUrlsTopUp;
exports.recordScanRunBatch = recordScanRunBatch;
exports.getScanRuns = getScanRuns;
exports.getScannedUrls = getScannedUrls;
exports.saveLinkScan = saveLinkScan;
exports.getProductCommentTally = getProductCommentTally;
exports.ensureCaptchaTable = ensureCaptchaTable;
exports.pruneCaptchaRequests = pruneCaptchaRequests;
exports.createCaptchaRequest = createCaptchaRequest;
exports.getCaptchaRequest = getCaptchaRequest;
exports.listCaptchaRequests = listCaptchaRequests;
exports.answerCaptchaRequest = answerCaptchaRequest;
exports.closeCaptchaRequest = closeCaptchaRequest;
exports.getTopCommentsForProduct = getTopCommentsForProduct;
exports.getUrlsMissingCommentDates = getUrlsMissingCommentDates;
exports.countMissingCommentDates = countMissingCommentDates;
exports.getLinksForComment = getLinksForComment;
exports.getLinkScans = getLinkScans;
exports.getLinksNeedingReplies = getLinksNeedingReplies;
exports.saveReplySkips = saveReplySkips;
exports.countReplySkips = countReplySkips;
exports.clearReplySkips = clearReplySkips;
exports.saveReplyDrafts = saveReplyDrafts;
exports.getReplyDrafts = getReplyDrafts;
exports.setReplyUsed = setReplyUsed;
exports.getClickedOnDay = getClickedOnDay;
exports.getClickersOnDay = getClickersOnDay;
exports.getRecentClickers = getRecentClickers;
exports.startPipelineCycle = startPipelineCycle;
exports.recordPipelineStage = recordPipelineStage;
exports.finishPipelineCycle = finishPipelineCycle;
exports.savePipelineScans = savePipelineScans;
exports.getCycleCoverage = getCycleCoverage;
exports.prunePipelineScans = prunePipelineScans;
exports.getPipelineCycles = getPipelineCycles;
exports.getAppState = getAppState;
exports.getLlmModel = getLlmModel;
exports.setLlmModel = setLlmModel;
exports.setAppState = setAppState;
exports.getClusterDateShare = getClusterDateShare;
exports.getPhotoRankPenalty = getPhotoRankPenalty;
exports.setPhotoRankPenalty = setPhotoRankPenalty;
exports.setClusterDateShare = setClusterDateShare;
exports.getGenreMix = getGenreMix;
exports.saveGenreMix = saveGenreMix;
exports.getServeOnlyClean = getServeOnlyClean;
exports.setServeOnlyClean = setServeOnlyClean;
exports.getRecentClickGenres = getRecentClickGenres;
exports.getOurRatioRetirePct = getOurRatioRetirePct;
exports.setOurRatioRetirePct = setOurRatioRetirePct;
exports.getOurRatioRules = getOurRatioRules;
exports.getOurRatioRuleFor = getOurRatioRuleFor;
exports.resetOurRatioRule = resetOurRatioRule;
exports.getOurRatioMinComments = getOurRatioMinComments;
exports.setOurRatioMinComments = setOurRatioMinComments;
exports.getOurRatioRetiredUrls = getOurRatioRetiredUrls;
exports.ratioRetiredHits = ratioRetiredHits;
exports.ourRatioRetiredSet = ourRatioRetiredSet;
exports.clampReviveRule = clampReviveRule;
exports.getReviveRule = getReviveRule;
exports.setReviveRule = setReviveRule;
exports.getReviveRuleFor = getReviveRuleFor;
exports.resetReviveRule = resetReviveRule;
exports.getReviveRules = getReviveRules;
exports.getReviveUrls = getReviveUrls;
exports.reviveSet = reviveSet;
exports.reviveSetFor = reviveSetFor;
exports.applyReviveRule = applyReviveRule;
exports.getServedTiktokUrls = getServedTiktokUrls;
exports.getUrlsWithProductComments = getUrlsWithProductComments;
exports.dbNow = dbNow;
exports.getJudgedLinks = getJudgedLinks;
exports.getPresenceLinks = getPresenceLinks;
exports.setPresenceCommentText = setPresenceCommentText;
exports.recordTiktokAccount = recordTiktokAccount;
exports.getPlatformAccounts = getPlatformAccounts;
exports.recordPlatformAccount = recordPlatformAccount;
exports.handlesOwnedByOthers = handlesOwnedByOthers;
exports.getClickHints = getClickHints;
exports.getTiktokAccounts = getTiktokAccounts;
exports.getFoundPresenceLinks = getFoundPresenceLinks;
exports.saveJudgedLinks = saveJudgedLinks;
exports.getLastActiveDay = getLastActiveDay;
exports.getJudgedLinkRows = getJudgedLinkRows;
exports.getRecentClickedLinks = getRecentClickedLinks;
exports.getRecentJudgedRate = getRecentJudgedRate;
exports.getRecentJudgedByProduct = getRecentJudgedByProduct;
exports.ensureGenrePauseTable = ensureGenrePauseTable;
exports.getUserPausedGenres = getUserPausedGenres;
exports.getGenreBalanceGroups = getGenreBalanceGroups;
exports.getServingGenreWeights = getServingGenreWeights;
exports.getAllGenrePauses = getAllGenrePauses;
exports.setGenrePauses = setGenrePauses;
exports.liftGenrePause = liftGenrePause;
exports.getBlockRules = getBlockRules;
exports.getGenreBlockOverrides = getGenreBlockOverrides;
exports.getBlockRulesForGenre = getBlockRulesForGenre;
exports.resetGenreBlockRules = resetGenreBlockRules;
exports.saveGenreBlockRules = saveGenreBlockRules;
exports.saveBlockRules = saveBlockRules;
exports.getJudgedVerdicts = getJudgedVerdicts;
exports.getFoundComments = getFoundComments;
exports.saveCommentPresence = saveCommentPresence;
exports.getPresenceHistoryForUser = getPresenceHistoryForUser;
exports.getPresenceHistory = getPresenceHistory;
exports.getPresenceAverages = getPresenceAverages;
exports.getLinkCategory = getLinkCategory;
exports.getLinkCategoriesFor = getLinkCategoriesFor;
exports.getLinkCategories = getLinkCategories;
exports.countLinkCategories = countLinkCategories;
exports.saveLinkCategories = saveLinkCategories;
exports.clearLinkCategories = clearLinkCategories;
exports.getChannelBios = getChannelBios;
exports.saveChannelBios = saveChannelBios;
exports.harvestChannelBios = harvestChannelBios;
exports.getBlockedLinksPage = getBlockedLinksPage;
exports.getBlockedChannels = getBlockedChannels;
exports.getBlockedUrlsForChannels = getBlockedUrlsForChannels;
exports.getBlockedLinkUrls = getBlockedLinkUrls;
exports.unblockLinks = unblockLinks;
exports.getBlockedPairs = getBlockedPairs;
exports.getBlockedUrls = getBlockedUrls;
exports.getBlockedPoolUrls = getBlockedPoolUrls;
exports.getBlockedChannelCounts = getBlockedChannelCounts;
exports.getBlockedIndex = getBlockedIndex;
exports.getBrokenUrls = getBrokenUrls;
exports.getBrokenLinks = getBrokenLinks;
exports.recordBrokenReadings = recordBrokenReadings;
exports.clearBrokenReadings = clearBrokenReadings;
exports.getConfirmedBrokenUrls = getConfirmedBrokenUrls;
exports.saveLinkStats = saveLinkStats;
exports.getLinkStats = getLinkStats;
exports.countLinkStats = countLinkStats;
exports.getLinkTitles = getLinkTitles;
exports.saveLinkTitles = saveLinkTitles;
exports.getUnrelatedCountsByUrl = getUnrelatedCountsByUrl;
exports.getTodayClickCountsByPlatform = getTodayClickCountsByPlatform;
exports.getHourlyClickTimes = getHourlyClickTimes;
exports.countRecentClicks = countRecentClicks;
exports.recordClick = recordClick;
exports.recordCleanSessionClick = recordCleanSessionClick;
exports.getCleanSessionClicks = getCleanSessionClicks;
exports.clearCleanSessionClicks = clearCleanSessionClicks;
exports.getPlatformLimits = getPlatformLimits;
exports.getGenreLimitOverrides = getGenreLimitOverrides;
exports.resetGenreLimits = resetGenreLimits;
exports.getPlatformLimit = getPlatformLimit;
exports.linkHasProduct = linkHasProduct;
exports.getProductCommentCountsByUrl = getProductCommentCountsByUrl;
exports.getLinkCommentTexts = getLinkCommentTexts;
exports.getProductCountsForUrl = getProductCountsForUrl;
exports.clampPriorityServe = clampPriorityServe;
exports.getPriorityServe = getPriorityServe;
exports.setPriorityServe = setPriorityServe;
exports.priorityOrder = priorityOrder;
exports.choosePriorityProduct = choosePriorityProduct;
exports.priorityBlocksFor = priorityBlocksFor;
exports.unblockPriorityExhausted = unblockPriorityExhausted;
exports.getPriorityBlockedCounts = getPriorityBlockedCounts;
exports.getPriorityBlockedLinks = getPriorityBlockedLinks;
exports.pickPriorityProductForUrl = pickPriorityProductForUrl;
exports.pickFairProductForUrl = pickFairProductForUrl;
exports.getEffectivePlatformLimits = getEffectivePlatformLimits;
exports.getEffectivePlatformLimit = getEffectivePlatformLimit;
exports.setPlatformLimit = setPlatformLimit;
exports.setPlatformRetireParams = setPlatformRetireParams;
exports.setPlatformEnabled = setPlatformEnabled;
exports.setPlatformRetireEnabled = setPlatformRetireEnabled;
exports.setPlatformHarvestEnabled = setPlatformHarvestEnabled;
exports.getHarvestPlatforms = getHarvestPlatforms;
exports.ensureUserProfileTable = ensureUserProfileTable;
exports.normalizePhone = normalizePhone;
exports.normalizeTelegram = normalizeTelegram;
exports.hasContact = hasContact;
exports.normalizeProfileUrl = normalizeProfileUrl;
exports.findProfileLinkConflicts = findProfileLinkConflicts;
exports.releaseProfileLink = releaseProfileLink;
exports.getUserProfile = getUserProfile;
exports.upsertUserProfile = upsertUserProfile;
exports.needsTiktokProfileFix = needsTiktokProfileFix;
exports.isProfileComplete = isProfileComplete;
exports.needsBankNameOnly = needsBankNameOnly;
exports.needsContactOnly = needsContactOnly;
exports.isBlockReason = isBlockReason;
exports.normalizeBank = normalizeBank;
exports.ensureBlockedUserTable = ensureBlockedUserTable;
exports.getAutoBlockCounts = getAutoBlockCounts;
exports.blockUser = blockUser;
exports.unblockUser = unblockUser;
exports.canAutoBlock = canAutoBlock;
exports.isTestUser = isTestUser;
exports.autoBlockStatus = autoBlockStatus;
exports.clearBlockByEmail = clearBlockByEmail;
exports.getBlockForEmail = getBlockForEmail;
exports.isEmailBlocked = isEmailBlocked;
exports.findBlockedRegistration = findBlockedRegistration;
exports.getBlockedByEmail = getBlockedByEmail;
exports.ensureAdminTables = ensureAdminTables;
exports.getResetAt = getResetAt;
exports.getVideoTaskEnabled = getVideoTaskEnabled;
exports.setVideoTaskEnabled = setVideoTaskEnabled;
exports.getPromoTaskEnabled = getPromoTaskEnabled;
exports.setPromoTaskEnabled = setPromoTaskEnabled;
exports.normaliseWordBand = normaliseWordBand;
exports.getProductWordBands = getProductWordBands;
exports.getProductWordBand = getProductWordBand;
exports.cleanVoiceBands = cleanVoiceBands;
exports.bandForVoice = bandForVoice;
exports.getProductCommentSettings = getProductCommentSettings;
exports.getProductPrompt = getProductPrompt;
exports.setProductPrompt = setProductPrompt;
exports.setProductCommentStyle = setProductCommentStyle;
exports.setProductTopList = setProductTopList;
exports.setProductVoiceBands = setProductVoiceBands;
exports.cleanVoiceOrder = cleanVoiceOrder;
exports.getVoiceOrder = getVoiceOrder;
exports.setVoiceOrder = setVoiceOrder;
exports.setProductWordBand = setProductWordBand;
exports.getActiveCommentProducts = getActiveCommentProducts;
exports.setActiveCommentProducts = setActiveCommentProducts;
exports.getReplyWordBand = getReplyWordBand;
exports.setReplyWordBand = setReplyWordBand;
exports.getDateWeights = getDateWeights;
exports.setDateWeights = setDateWeights;
exports.getApk = getApk;
exports.setApk = setApk;
exports.getGuideVideos = getGuideVideos;
exports.addGuideVideo = addGuideVideo;
exports.updateGuideVideo = updateGuideVideo;
exports.deleteGuideVideo = deleteGuideVideo;
exports.moveGuideVideo = moveGuideVideo;
exports.recordAppVersion = recordAppVersion;
exports.getUserAppVersions = getUserAppVersions;
exports.deleteApk = deleteApk;
exports.createAppToken = createAppToken;
exports.getUserIdByAppToken = getUserIdByAppToken;
exports.getUserNameEmail = getUserNameEmail;
exports.ensureCommentsTable = ensureCommentsTable;
exports.getOptionPrompts = getOptionPrompts;
exports.setOptionPrompt = setOptionPrompt;
exports.getEditedPrompts = getEditedPrompts;
exports.getEditedPrompt = getEditedPrompt;
exports.setEditedPrompt = setEditedPrompt;
exports.productsWithComments = productsWithComments;
exports.getCategoryComments = getCategoryComments;
exports.saveCategoryComments = saveCategoryComments;
exports.saveVoiceBatch = saveVoiceBatch;
exports.pruneUntaggedComments = pruneUntaggedComments;
exports.addCategoryVoice = addCategoryVoice;
exports.setCategoryVoices = setCategoryVoices;
exports.acquireCategoryLock = acquireCategoryLock;
exports.releaseCategoryLock = releaseCategoryLock;
exports.getGeneratedComments = getGeneratedComments;
exports.getCommentSetSizes = getCommentSetSizes;
exports.deleteGeneratedComment = deleteGeneratedComment;
exports.deleteCategoryComment = deleteCategoryComment;
exports.saveGeneratedComments = saveGeneratedComments;
exports.acquireCommentLock = acquireCommentLock;
exports.releaseCommentLock = releaseCommentLock;
exports.getCommentGenStatus = getCommentGenStatus;
exports.ensurePromoTables = ensurePromoTables;
exports.createPromoVideo = createPromoVideo;
exports.deletePromoVideo = deletePromoVideo;
exports.setPromoActive = setPromoActive;
exports.setPromoLinkPaid = setPromoLinkPaid;
exports.getPromoVideosForUser = getPromoVideosForUser;
exports.getPromoAccounts = getPromoAccounts;
exports.savePromoAccounts = savePromoAccounts;
exports.recordPromoDownload = recordPromoDownload;
exports.countPromoLinksToday = countPromoLinksToday;
exports.submitPromoLink = submitPromoLink;
exports.getUserPromoLinkCount = getUserPromoLinkCount;
exports.getPromoAdminData = getPromoAdminData;
exports.ensurePromoGenTable = ensurePromoGenTable;
exports.getGeneratedPromo = getGeneratedPromo;
exports.saveGeneratedPromo = saveGeneratedPromo;
exports.acquirePromoLock = acquirePromoLock;
exports.releasePromoLock = releasePromoLock;
exports.ensureReferralTables = ensureReferralTables;
exports.assignReferralCode = assignReferralCode;
exports.assignMissingReferralCodes = assignMissingReferralCodes;
exports.getUserReferralCode = getUserReferralCode;
exports.findUserByReferralCode = findUserByReferralCode;
exports.getReferralOf = getReferralOf;
exports.recordReferral = recordReferral;
exports.getReferralEarnings = getReferralEarnings;
exports.getAllReferralEarnings = getAllReferralEarnings;
exports.getUserPendingPayments = getUserPendingPayments;
exports.getUnreadReplies = getUnreadReplies;
exports.markRepliesRead = markRepliesRead;
exports.submitAccountEmail = submitAccountEmail;
exports.getUserAccountSubmissions = getUserAccountSubmissions;
exports.getAccountSubmissions = getAccountSubmissions;
exports.reviewAccountSubmission = reviewAccountSubmission;
exports.markAccountSubmissionsPaid = markAccountSubmissionsPaid;
exports.unmarkAccountSubmissionPaid = unmarkAccountSubmissionPaid;
exports.getAccountPayByUser = getAccountPayByUser;
exports.countPendingAccountSubmissions = countPendingAccountSubmissions;
exports.getAccountTaskDomain = getAccountTaskDomain;
exports.setAccountTaskDomain = setAccountTaskDomain;
exports.getAccountTaskPassword = getAccountTaskPassword;
exports.setAccountTaskPassword = setAccountTaskPassword;
exports.getAccountTaskRecovery = getAccountTaskRecovery;
exports.setAccountTaskRecovery = setAccountTaskRecovery;
exports.getAccountTaskOpen = getAccountTaskOpen;
exports.setAccountTaskOpen = setAccountTaskOpen;
exports.getProductPlatforms = getProductPlatforms;
exports.setProductPlatforms = setProductPlatforms;
exports.activeProductsForPlatform = activeProductsForPlatform;
exports.approveUserPay = approveUserPay;
exports.unapproveUserPay = unapproveUserPay;
exports.deleteUser = deleteUser;
exports.apportionPayByGenre = apportionPayByGenre;
exports.getRecentPayDays = getRecentPayDays;
exports.markUserPaid = markUserPaid;
exports.undoMarkPaid = undoMarkPaid;
exports.consumePayNotice = consumePayNotice;
exports.getAllPendingPay = getAllPendingPay;
exports.getPromoDownloadInfo = getPromoDownloadInfo;
exports.hasDownloadedVideo = hasDownloadedVideo;
exports.countPromoDownloadsToday = countPromoDownloadsToday;
exports.getAllGeneratedPromo = getAllGeneratedPromo;
exports.resetAllData = resetAllData;
exports.restoreGlobalReset = restoreGlobalReset;
exports.resetUserData = resetUserData;
exports.restoreUserReset = restoreUserReset;
exports.recordLoginDay = recordLoginDay;
exports.hasAnyLoginDay = hasAnyLoginDay;
exports.getUserProduct = getUserProduct;
exports.setUserProduct = setUserProduct;
exports.clearUserProduct = clearUserProduct;
exports.getVideoAccess = getVideoAccess;
exports.requestVideoAccess = requestVideoAccess;
exports.setVideoAccess = setVideoAccess;
exports.addVideoSubmission = addVideoSubmission;
exports.getVideoSubmissions = getVideoSubmissions;
exports.setVideoPaid = setVideoPaid;
exports.setVideoSubmissionStatus = setVideoSubmissionStatus;
exports.addAdminMessage = addAdminMessage;
exports.getUnreadMessages = getUnreadMessages;
exports.markMessageRead = markMessageRead;
exports.addMessageReply = addMessageReply;
exports.deleteMessageReply = deleteMessageReply;
exports.deleteAdminMessage = deleteAdminMessage;
exports.getPayAdjustments = getPayAdjustments;
exports.adjustPendingPay = adjustPendingPay;
exports.addCommentedSubmission = addCommentedSubmission;
exports.addScreenshot = addScreenshot;
exports.getAutoUpdateTimes = getAutoUpdateTimes;
exports.getDayLinks = getDayLinks;
exports.getDayPlatformLinks = getDayPlatformLinks;
exports.getDayOwnLinks = getDayOwnLinks;
exports.getUserPlatformLinks = getUserPlatformLinks;
exports.getLastWorkByUser = getLastWorkByUser;
exports.getPayGenreWeights = getPayGenreWeights;
exports.getAdminData = getAdminData;
exports.getDailySignups = getDailySignups;
exports.getClickCountsForUrls = getClickCountsForUrls;
exports.getLinkTitlesForUrls = getLinkTitlesForUrls;
exports.getProductCommentCountsForUrls = getProductCommentCountsForUrls;
exports.getScanCoverageForUrls = getScanCoverageForUrls;
exports.getLinkStatsForUrls = getLinkStatsForUrls;
exports.getChannelBiosForHandles = getChannelBiosForHandles;
exports.getRatioRetiredAmong = getRatioRetiredAmong;
const pg_1 = require("pg");
const poolCache_1 = require("./poolCache");
const lookalike_1 = require("./lookalike");
// Loaded for its side effect: this bundle's copy of the genre tables joins the
// process-wide list of added genres (see lib/genreRegistry.ts).
require("./genreRegistry");
const blob_1 = require("@vercel/blob");
const crypto_1 = require("crypto");
const config_1 = require("./config");
const titleFilter_1 = require("./titleFilter");
const platformComments_1 = require("./platformComments");
const referrals_1 = require("./referrals");
const clusterMix_1 = require("./clusterMix");
const videos_1 = require("./videos");
const igOwner_1 = require("./igOwner");
const rawUrl = process.env.DATABASE_URL || '';
// Neon / most hosted Postgres require SSL; local dev usually doesn't.
const needsSSL = rawUrl.includes('sslmode=') || /neon\.tech|supabase|amazonaws|render\.com/.test(rawUrl);
/**
 * The connection string with any `sslmode` parameter removed.
 *
 * pg-connection-string warns on every boot that 'prefer' / 'require' /
 * 'verify-ca' are currently treated as 'verify-full' and will change meaning in
 * pg v9 — noise in the Vercel logs, and a real trap: on that upgrade a
 * `sslmode=require` URL would start demanding a verifiable certificate chain,
 * which hosted Postgres behind a proxy does not always present, and every query
 * would fail at once.
 *
 * Stripping it makes the explicit `ssl` option below the single source of truth.
 * SSL is still ON — passing an ssl object enables it — so nothing about the
 * connection changes today, and the pg v9 semantics change cannot reach us.
 */
function stripSslMode(raw) {
    const re = /([?&])sslmode=[^&]*(&|$)/gi;
    let out = raw;
    // Looped: one global pass consumes the separator between two adjacent
    // sslmode params, so a repeated parameter would survive a single replace.
    for (let prev = ''; prev !== out;) {
        prev = out;
        out = out.replace(re, (_m, pre, post) => (post === '&' ? pre : ''));
    }
    return out;
}
const url = stripSslMode(rawUrl);
// Reuse a single Pool across hot-reloads / serverless invocations.
const globalForPool = globalThis;
exports.pool = globalForPool._pgPool ??
    new pg_1.Pool({
        connectionString: url,
        ssl: needsSSL ? { rejectUnauthorized: false } : undefined,
        max: 5,
    });
if (!globalForPool._pgPool)
    globalForPool._pgPool = exports.pool;
// ── What the watched reads (lib/poolCache) ask before reloading a table ──────
//
// Postgres's own write counters. One row per table, so asking costs nothing
// next to the 10–135 MB the answer saves when it is "nothing was written".
(0, poolCache_1.setWriteProbe)(async (tables) => {
    const { rows } = await exports.pool.query(`SELECT relname, n_tup_ins::text AS ins, n_tup_upd::text AS upd, n_tup_del::text AS del,
            pg_postmaster_start_time()::text AS boot
       FROM pg_stat_user_tables
      WHERE schemaname = current_schema() AND relname = ANY($1::text[])`, [tables]);
    const out = {};
    for (const r of rows)
        out[r.relname] = { ins: Number(r.ins), upd: Number(r.upd), del: Number(r.del) };
    return { boot: rows[0]?.boot ?? '', tables: out };
});
// Watermarks below come from dbNow() — the database's clock, since they are
// compared with ITS timestamps, not this instance's.
/**
 * How far behind its watermark a delta re-reads. A row is stamped when its
 * statement STARTS and seen when it commits, so a slow write can surface
 * behind the mark; three minutes is far beyond any statement here, and reading
 * a row twice costs nothing — every delta below is idempotent.
 */
const DELTA_MARGIN = `interval '3 minutes'`;
/** Where each watched read got to: the database time its value is complete up to. */
const watchMarks = {};
/**
 * A watched read over a table whose rows are stamped when written (`stampCol`)
 * and never deleted in the normal run of things: a full load once, then only
 * the rows written since. A delete anywhere sends it back to the full load.
 */
function watchStamped(key, table, checkMs, loadAll, 
/** Fold the rows written since `mark` (a timestamptz) into `prev`. */
foldSince) {
    return (0, poolCache_1.watched)(key, {
        tables: [table],
        checkMs,
        load: async () => {
            const at = await dbNow();
            void ensureDeltaIndexes();
            const v = await loadAll();
            watchMarks[key] = at;
            return v;
        },
        delta: async (prev, ch) => {
            const mark = watchMarks[key];
            if (!mark || ch[table]?.del)
                return null;
            const at = await dbNow();
            await foldSince(prev, mark);
            watchMarks[key] = at;
            return prev;
        },
    });
}
// The deltas filter on the stamp column, so each wants an index on it. Made
// once, apart from the tables' own DDL and best-effort: without one a delta is
// a filtered scan — slower, still correct, and still nothing like a download.
let deltaIndexes = null;
function ensureDeltaIndexes() {
    if (!deltaIndexes) {
        deltaIndexes = (async () => {
            const want = {
                blocked_link_at_idx: 'blocked_link (blocked_at)',
                link_title_at_idx: 'link_title (fetched_at)',
                link_comment_scan_at_idx: 'link_comment_scan (scanned_at)',
                link_category_at_idx: 'link_category (decided_at)',
                channel_bio_at_idx: 'channel_bio (updated_at)',
                link_stat_at_idx: 'link_stat (fetched_at)',
            };
            await ensureClickedTable();
            // Asked first: CREATE INDEX IF NOT EXISTS still takes the table's lock to
            // find out, and that would stall writers on every cold start.
            const { rows } = await exports.pool.query('SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname = ANY($1::text[])', [Object.keys(want)]);
            const have = new Set(rows.map((r) => r.indexname));
            for (const [name, on] of Object.entries(want)) {
                if (!have.has(name))
                    await exports.pool.query(`CREATE INDEX IF NOT EXISTS ${name} ON ${on}`).catch(() => { });
            }
        })().catch(() => {
            deltaIndexes = null;
        });
    }
    return deltaIndexes;
}
// Lazily create the per-user click-tracking table (runs once per process).
let ensured = null;
function ensureClickedTable() {
    if (!ensured) {
        ensured = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS clicked_link (
          id           BIGSERIAL PRIMARY KEY,
          user_id      TEXT NOT NULL,
          url          TEXT NOT NULL,
          search_query TEXT,
          platform     TEXT,
          -- The product this click was made FOR, stamped at click time. Retirement
          -- is counted per product, so this must be frozen here: reading it from
          -- the user's CURRENT product instead would silently re-attribute every
          -- past click whenever a user is moved to a different product.
          product      TEXT,
          clicked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (user_id, url)
        );
        ALTER TABLE clicked_link ADD COLUMN IF NOT EXISTS product TEXT;
        -- The comment the server handed out for this click. Stored because it
        -- is the only record of what the user was ASKED to post: for a link
        -- where the comment never appeared, the assigned text is the evidence,
        -- and it cannot be reconstructed later from a pool that rotates daily.
        ALTER TABLE clicked_link ADD COLUMN IF NOT EXISTS served_comment TEXT;
        CREATE INDEX IF NOT EXISTS clicked_link_user_idx ON clicked_link (user_id);
        CREATE INDEX IF NOT EXISTS clicked_link_url_idx ON clicked_link (url);
        -- Per-product counting is the hot path for retirement.
        CREATE INDEX IF NOT EXISTS clicked_link_product_url_idx ON clicked_link (product, url);
        -- Lets the one-time backfill probe below be O(1); empty once it has run.
        CREATE INDEX IF NOT EXISTS clicked_link_unstamped_idx ON clicked_link (id) WHERE product IS NULL;

        -- Links users flagged as unrelated to humanizers (does NOT count toward
        -- the click/retire quota). One flag per user per link.
        CREATE TABLE IF NOT EXISTS unrelated_link (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT NOT NULL,
          url         TEXT NOT NULL,
          platform    TEXT,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (user_id, url)
        );
        CREATE INDEX IF NOT EXISTS unrelated_link_url_idx ON unrelated_link (url);

        -- Links the admin permanently blocked (indeed unrelated). Kept separate
        -- from videos.json so a blocked link stays hidden even if a newly uploaded
        -- list re-introduces it — filtered out at serve time, never deleted.
        CREATE TABLE IF NOT EXISTS blocked_link (
          url        TEXT PRIMARY KEY,
          blocked_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- BLOCKS ARE PER GENRE. A video judged unrelated to humanizers can be
        -- exactly what the website-builder pool wants, so a block says which
        -- genre it was decided for and only that genre's pool honours it.
        -- Every block made before this column existed was a humanizer
        -- judgement, which is what the default records.
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS genre TEXT NOT NULL DEFAULT 'humanizer';
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'blocked_link'::regclass AND contype = 'p'
               AND array_length(conkey, 1) = 1
          ) THEN
            ALTER TABLE blocked_link DROP CONSTRAINT blocked_link_pkey;
            ALTER TABLE blocked_link ADD PRIMARY KEY (url, genre);
          END IF;
        END $$;
        CREATE INDEX IF NOT EXISTS blocked_link_genre_idx ON blocked_link (genre);
        -- WHO POSTED IT, for links whose URL does not say. An Instagram post is
        -- /p/<code>/ and names nobody, and blocking removes it from the pool, so
        -- without this a blocked Instagram link can never be charged to its
        -- channel and every Instagram Active % is unknowable. Filled at block
        -- time; older rows by scripts/backfill-blocked-instagram-owners.mjs.
        -- NULL for TikTok and YouTube, whose URL already carries the handle.
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS account TEXT;
        CREATE INDEX IF NOT EXISTS blocked_link_account_idx ON blocked_link (account) WHERE account IS NOT NULL;
        -- WHY IT WAS BLOCKED, when something other than an admin's click did it.
        -- NULL is a hand block. 'priority_exhausted' is priority serving giving
        -- up on a link (see PriorityServe); reason_note says what was tried.
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS reason TEXT;
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS reason_note TEXT;

        -- Links the platform no longer serves: deleted, made private, or taken
        -- down. Held apart from blocked_link because they are a different fact
        -- and have a different fate — a block is a judgement we made and keep,
        -- while a broken link is a state of the world that can reverse itself
        -- when a post is unhidden or a region block lifts.
        --
        -- misses counts CONSECUTIVE dead readings. One is never enough: the
        -- same empty response comes back from a rate limit or a bad minute on
        -- TikTok's side, and condemning a live link on one reading would quietly
        -- shrink the pool.
        -- Clicks made while "serve only links with none of ours" is ON.
        --
        -- Held apart from clicked_link because it answers a different question
        -- and has a different lifetime. clicked_link is the permanent record of
        -- what a user has ever opened, and while that setting is on it is
        -- deliberately IGNORED so a link with none of ours comes back round.
        -- Without a second record a user would then be handed the same link on
        -- every fetch of the session. This is that record, and it is wiped every
        -- time the setting is switched, so each ON session starts empty.
        CREATE TABLE IF NOT EXISTS clean_session_click (
          user_id    TEXT NOT NULL,
          url        TEXT NOT NULL,
          clicked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, url)
        );

        CREATE TABLE IF NOT EXISTS broken_link (
          url          TEXT PRIMARY KEY,
          reason       TEXT NOT NULL DEFAULT '',
          misses       INT  NOT NULL DEFAULT 1,
          first_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_checked TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS broken_link_seen_idx ON broken_link (first_seen DESC);

        -- Cached video titles (fetched once from the platform, reused forever).
        CREATE TABLE IF NOT EXISTS link_title (
          url        TEXT PRIMARY KEY,
          title      TEXT NOT NULL,
          fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Live engagement counts refreshed from TikTok's embed endpoint, kept
        -- out of videos.json so a refresh pass is a cheap upsert per batch
        -- instead of a 24 MB blob rewrite. Overlaid onto the pool at read time.
        -- Audience category per link, decided from its caption + channel bio.
        -- Kept out of videos.json for the same reason as link_stat: categorising
        -- a batch is an upsert, not a 24 MB blob rewrite.
        -- One day's comment-presence score for one user: of the links they
        -- opened that day, how many actually carry a comment from their own
        -- account. Stored per DAY so the badge can be an average over time
        -- rather than a single snapshot that a bad afternoon would ruin.
        CREATE TABLE IF NOT EXISTS comment_presence (
          user_id    TEXT NOT NULL,
          day        DATE NOT NULL,
          checked    INT  NOT NULL,
          found      INT  NOT NULL,
          -- Links we could not judge (unresolvable, or more comments than
          -- TikTok will serve). Excluded from the percentage rather than
          -- counted as a miss.
          skipped    INT  NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day)
        );
        -- One judged link. This is the RESUME LEDGER: a user can open 160 links
        -- in a day and reading them all takes minutes, far past a serverless
        -- request, so the work has to survive being cut off part-way. Recording
        -- each link also makes a re-run idempotent — already-judged links are
        -- skipped instead of counted twice.
        CREATE TABLE IF NOT EXISTS comment_presence_link (
          user_id   TEXT NOT NULL,
          day       DATE NOT NULL,
          url       TEXT NOT NULL,
          found     BOOLEAN NOT NULL,
          judgeable BOOLEAN NOT NULL,
          checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day, url)
        );
        -- What the user actually wrote, and how many comments the video has.
        -- Both come free from the read that judged the link; without them the
        -- admin has only a true/false and no way to check the machine's work.
        ALTER TABLE comment_presence_link ADD COLUMN IF NOT EXISTS comment_text TEXT;
        ALTER TABLE comment_presence_link ADD COLUMN IF NOT EXISTS comment_total INT;
        CREATE INDEX IF NOT EXISTS comment_presence_link_day
          ON comment_presence_link (user_id, day);
        -- The numeric TikTok id behind a user's @handle, learned from a comment
        -- of theirs that a presence check found. TikTok returns it in the
        -- comment list and nowhere else, and it is a snowflake — so it dates
        -- the account (see lib/tiktokId). One row per user, keyed to the handle
        -- it was learned from, so changing the profile link invalidates it
        -- rather than silently dating the wrong account.
        CREATE TABLE IF NOT EXISTS tiktok_account (
          user_id    TEXT PRIMARY KEY,
          handle     TEXT NOT NULL,
          uid        TEXT NOT NULL,
          seen_at    TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- The YouTube / Reddit account a worker actually comments from, learned
        -- when a check finds the exact comment they were handed (served_comment)
        -- on a post. Nobody registers a Reddit name, and the YouTube profile link
        -- is often blank or a different channel — see lib/platformComments.
        CREATE TABLE IF NOT EXISTS platform_account (
          user_id    TEXT NOT NULL,
          platform   TEXT NOT NULL,
          handle     TEXT NOT NULL,
          seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, platform)
        );
        CREATE INDEX IF NOT EXISTS platform_account_handle_idx ON platform_account (platform, handle);
        -- One turn of the automatic cycle: harvest -> extract -> categorise
        -- -> recluster. app_kv only ever holds the LATEST tick, which answers
        -- "what is it doing now" and nothing about what it has done — so every
        -- cycle gets a row here and each stage folds its totals in as it
        -- finishes.
        CREATE TABLE IF NOT EXISTS pipeline_cycle (
          id          BIGSERIAL PRIMARY KEY,
          started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          finished_at TIMESTAMPTZ,
          -- {"harvest": {...}, "extract": {...}, ...} — whatever each stage
          -- reported, kept whole rather than flattened into columns that would
          -- need a migration every time a stage learns to report something new.
          stages      JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX IF NOT EXISTS pipeline_cycle_started
          ON pipeline_cycle (started_at DESC);
        -- What the extract stage found on each link, PER CYCLE.
        --
        -- pipeline_cycle keeps totals, which cannot answer the question that
        -- matters: of the links that had none of our comments last time, how
        -- many have one now? That is a per-link comparison between two cycles,
        -- so each cycle keeps its own row per link.
        --
        -- Clusters are stored as they were AT SCAN TIME. They are relative and
        -- move when the pool changes, so reading them back later would report a
        -- link under a cluster it was not in when it was read.
        CREATE TABLE IF NOT EXISTS pipeline_scan (
          cycle_id     BIGINT NOT NULL,
          url          TEXT   NOT NULL,
          our_count    INT    NOT NULL DEFAULT 0,
          read_count   INT    NOT NULL DEFAULT 0,
          rank_cluster INT,
          date_cluster INT,
          PRIMARY KEY (cycle_id, url)
        );
        CREATE INDEX IF NOT EXISTS pipeline_scan_cycle ON pipeline_scan (cycle_id);
        -- Small named values that do not deserve a column of their own: a
        -- cursor into a long job, the summary of its last run. app_state is a
        -- single row of named columns, which is the wrong shape for anything
        -- that comes and goes with a feature.
        CREATE TABLE IF NOT EXISTS app_kv (
          key        TEXT PRIMARY KEY,
          value      TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- One press of "Extract comments": what was scanned, when, and what it
        -- found. link_comment_scan only ever holds the LATEST answer per link,
        -- so without this every re-scan erased the number it replaced and there
        -- was no way to see whether our comments were spreading or not.
        --
        -- Runs are grouped by SCOPE — the cluster selection and filters that
        -- defined the set of links. Two scopes cover different links, so their
        -- numbers are not comparable and never share a line on the graph.
        CREATE TABLE IF NOT EXISTS link_scan_run (
          id            BIGSERIAL PRIMARY KEY,
          scope_key     TEXT NOT NULL,
          scope_label   TEXT NOT NULL,
          started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          -- Running totals, added to as each batch finishes, so a run that is
          -- stopped half way still reports what it actually read.
          links         INT NOT NULL DEFAULT 0,
          comments_read INT NOT NULL DEFAULT 0,
          ours          INT NOT NULL DEFAULT 0,
          links_with_ours INT NOT NULL DEFAULT 0,
          -- {"purifytext": 12, "humlexic": 3} — how many of each product.
          per_product   JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX IF NOT EXISTS link_scan_run_scope
          ON link_scan_run (scope_key, started_at DESC);
        -- Which links a run has already read. A press re-reads everything, so
        -- the ledger is per RUN rather than per link: it makes one run resumable
        -- across requests without making the next press skip anything.
        CREATE TABLE IF NOT EXISTS link_scan_event (
          run_id     BIGINT NOT NULL,
          url        TEXT NOT NULL,
          scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (run_id, url)
        );
        -- What a comment scan found on one link. Drives BOTH the serving
        -- order inside a cluster and the reply generator.
        CREATE TABLE IF NOT EXISTS link_comment_scan (
          url            TEXT PRIMARY KEY,
          scanned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
          -- Comments we could read, and what TikTok claims exist.
          read_count     INT NOT NULL DEFAULT 0,
          total_count    INT,
          complete       BOOLEAN NOT NULL DEFAULT false,
          -- How many of OUR product comments are on the video, and how far up
          -- the highest one sits (0 = very top). NULL rank = none found.
          our_count      INT NOT NULL DEFAULT 0,
          best_rank      INT,
          -- The video's own top comment, kept even when unrelated to us: it is
          -- what the reply generator writes against.
          top_text       TEXT,
          top_user       TEXT,
          top_likes      INT
        );
        -- One of OUR product comments found on a link. Position and likes are
        -- the two things worth knowing: how visible it is, and how it landed.
        CREATE TABLE IF NOT EXISTS link_product_comment (
          url        TEXT NOT NULL,
          product    TEXT NOT NULL,
          rank       INT  NOT NULL,
          likes      INT  NOT NULL DEFAULT 0,
          username   TEXT,
          text       TEXT,
          PRIMARY KEY (url, product, rank)
        );
        CREATE INDEX IF NOT EXISTS link_product_comment_url ON link_product_comment (url);
        -- WHEN THE COMMENT WAS POSTED, from TikTok's own create_time rather than
        -- from our clock. Every other date on this data is when a scan happened
        -- to run, so "comments from the last 30 days" could only ever mean "links
        -- we looked at in the last 30 days" — a different question, and the wrong
        -- one. Null on every row written before this existed; a re-extract fills
        -- it with the real date, because the date comes from TikTok and not from
        -- the moment we asked.
        ALTER TABLE link_product_comment ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;
        CREATE INDEX IF NOT EXISTS link_product_comment_posted
          ON link_product_comment (posted_at);
        -- A reply we generated for a video's top comment, recommending one of
        -- our products in the context of what that comment actually says.
        CREATE TABLE IF NOT EXISTS comment_reply_draft (
          id           BIGSERIAL PRIMARY KEY,
          url          TEXT NOT NULL,
          top_text     TEXT NOT NULL,
          top_user     TEXT,
          product      TEXT NOT NULL,
          reply        TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          used         BOOLEAN NOT NULL DEFAULT false
        );
        CREATE INDEX IF NOT EXISTS comment_reply_draft_url ON comment_reply_draft (url);
        -- Top comments judged NOT about humanizers or AI detection. Recorded so
        -- they are never re-sent to the model: without this every run would pay
        -- for the same verdict again on the same thousands of comments.
        CREATE TABLE IF NOT EXISTS comment_reply_skip (
          url        TEXT PRIMARY KEY,
          top_text   TEXT,
          reason     TEXT NOT NULL DEFAULT 'unrelated',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS link_category (
          url        TEXT PRIMARY KEY,
          category   TEXT NOT NULL,
          decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- A channel's bio, keyed by handle. verify_link stores the bio per LINK,
        -- but merging into the pool drops it, so a merged link has no bio to be
        -- categorised from. A bio describes the CHANNEL, so one row per handle
        -- serves every link that channel ever posts.
        CREATE TABLE IF NOT EXISTS channel_bio (
          handle     TEXT PRIMARY KEY,
          bio        TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS link_stat (
          url         TEXT PRIMARY KEY,
          heart_count BIGINT,
          view_count  BIGINT,
          fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- TikTok photo-mode posts (image carousels) are served under /video/<id>
        -- in search results and only become /photo/<id> in the browser, so the
        -- URL cannot identify them. The counts refresh reads it for free.
        ALTER TABLE link_stat ADD COLUMN IF NOT EXISTS is_photo BOOLEAN;
      `)
            .then(() => undefined)
            .catch((e) => {
            // Reset so a transient failure can be retried on the next call.
            ensured = null;
            throw e;
        });
    }
    return ensured;
}
async function getClickedUrls(userId) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url FROM clicked_link WHERE user_id = $1', [userId]);
    return rows.map((r) => r.url);
}
// ── TikTok comment verification (weekly validity) ────────────────────────────
// A local Playwright checker opens each user's submitted TikTok sample link,
// reads the comments, and if the user's own @username is present marks them
// valid for 7 days. Validity is stored here; the dashboard shows the badge.
let ensuredValidity = null;
function ensureValidityTable() {
    if (!ensuredValidity) {
        ensuredValidity = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS user_validity (
          user_id     TEXT PRIMARY KEY,
          valid_until TIMESTAMPTZ,
          checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredValidity = null;
            throw e;
        });
    }
    return ensuredValidity;
}
// Mark a user valid for `days` from now (the check day). Used when the checker
// finds the user's username among a sample video's comments.
async function setUserValid(userId, days) {
    await ensureValidityTable();
    await exports.pool.query(`INSERT INTO user_validity (user_id, valid_until, checked_at)
     VALUES ($1, now() + ($2::text || ' days')::interval, now())
     ON CONFLICT (user_id) DO UPDATE SET
       valid_until = now() + ($2::text || ' days')::interval,
       checked_at  = now()`, [userId, String(Math.max(1, Math.floor(days)))]);
}
// Mark a user UNVERIFIED after a check that did NOT find their account. We KEEP a
// row (valid_until = NULL, checked_at = now) rather than deleting it, so the
// dashboard can tell "checked but account not found" (→ ⚠ warning) apart from
// "never checked yet".
async function clearUserValidity(userId) {
    await ensureValidityTable();
    await exports.pool.query(`INSERT INTO user_validity (user_id, valid_until, checked_at)
     VALUES ($1, NULL, now())
     ON CONFLICT (user_id) DO UPDATE SET valid_until = NULL, checked_at = now()`, [userId]);
}
// Fully remove a user's validity row (back to the "never checked" state).
async function deleteUserValidity(userId) {
    await ensureValidityTable();
    await exports.pool.query('DELETE FROM user_validity WHERE user_id = $1', [userId]);
}
/**
 * Can this user work yet?
 *
 * True once a check has found their TikTok username among the verification
 * video's commenters and that result has not expired. Everyone else is held at
 * the gate — this is the single source of truth for it, used by the web
 * dashboard, the app's link feed and both click endpoints.
 */
async function isUserVerified(userId) {
    await ensureValidityTable();
    const { rows } = await exports.pool.query(`SELECT (valid_until IS NOT NULL AND valid_until > now()) AS ok
       FROM user_validity WHERE user_id = $1`, [userId]);
    return rows[0]?.ok === true;
}
/** validUntil + checkedAt for one user, for the "we checked and…" message. */
async function getUserValidity(userId) {
    await ensureValidityTable();
    const { rows } = await exports.pool.query('SELECT valid_until, checked_at FROM user_validity WHERE user_id = $1', [userId]);
    const r = rows[0];
    return {
        validUntil: r?.valid_until ? new Date(r.valid_until).toISOString() : null,
        checkedAt: r?.checked_at ? new Date(r.checked_at).toISOString() : null,
    };
}
// user_id → { validUntil (ISO or null), checkedAt (ISO) } for everyone who has a
// validity row. A row with validUntil === null means "checked, account not found".
async function getAllUserValidity() {
    await ensureValidityTable();
    const { rows } = await exports.pool.query('SELECT user_id, valid_until, checked_at FROM user_validity');
    const out = {};
    for (const r of rows)
        out[r.user_id] = {
            validUntil: r.valid_until ? new Date(r.valid_until).toISOString() : null,
            checkedAt: r.checked_at ? new Date(r.checked_at).toISOString() : null,
        };
    return out;
}
// The list the local checker pulls: each user's TikTok profile URL plus the
// TikTok sample links they submitted while reporting (last 14 days). The API
// route derives the @username from tiktok_url.
async function getTiktokVerifyList() {
    await Promise.all([ensureUserProfileTable(), ensureClickedTable()]);
    const { rows } = await exports.pool.query(`SELECT p.user_id, p.tiktok_url, p.name AS profile_name, u.name AS auth_name, u.email,
            array_agg(DISTINCT cs.sample_url)
              FILTER (WHERE cs.sample_url IS NOT NULL AND cs.sample_url <> ''
                        AND cs.sample_url ILIKE '%tiktok.com%') AS sample_urls
       FROM user_profile p
       LEFT JOIN "user" u ON u.id = p.user_id
       LEFT JOIN commented_submission cs
              ON cs.user_id = p.user_id
             AND cs.platform = 'tiktok'
             AND cs.submitted_at >= now() - interval '14 days'
      WHERE p.tiktok_url IS NOT NULL AND p.tiktok_url <> ''
      GROUP BY p.user_id, p.tiktok_url, p.name, u.name, u.email`);
    return rows
        .map((r) => ({
        userId: r.user_id,
        name: r.profile_name || r.auth_name || r.email || '',
        tiktokUrl: r.tiktok_url,
        sampleUrls: r.sample_urls ?? [],
    }))
        .filter((r) => r.sampleUrls.length > 0);
}
// ── How fast each user moves to the next link ────────────────────────────────
//
// The gap between two consecutive links SERVED to one user — how long they spend
// on a link before tapping Next. Kept as a running sum per user per day
// (Addis Ababa days, like pay), so the daily average is total_ms / gaps and no
// query ever has to walk clicked_link to work it out.
//
// THE GAP. The app measures it on the phone (tap to tap) and sends gap_ms with
// the click; an older app sends nothing, and the server's own time since this
// user's last served link is used instead.
//
// A BREAK IS NOT A GAP. A user who stops for lunch would otherwise drag the
// average up by an hour; anything over LINK_PACE_BREAK_MS is counted as a break
// and left out of the average.
exports.LINK_PACE_BREAK_MS = 20 * 60000;
const LINK_PACE_TZ = 'Africa/Addis_Ababa';
let paceEnsured = null;
function ensureLinkPaceTables() {
    if (!paceEnsured) {
        paceEnsured = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS link_pace_last (
          user_id   TEXT PRIMARY KEY,
          served_at TIMESTAMPTZ NOT NULL
        );
        CREATE TABLE IF NOT EXISTS link_pace_daily (
          user_id    TEXT NOT NULL,
          day        DATE NOT NULL,
          -- Gaps that went into the average, and their total.
          gaps       INTEGER NOT NULL DEFAULT 0,
          total_ms   BIGINT NOT NULL DEFAULT 0,
          min_ms     BIGINT,
          max_ms     BIGINT,
          -- Gaps longer than LINK_PACE_BREAK_MS, kept out of the average.
          breaks     INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day)
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            paceEnsured = null;
            throw e;
        });
    }
    return paceEnsured;
}
/**
 * Note one link served to this user. `clientGapMs` is the phone's own tap-to-tap
 * time, when the app sent one. Returns the gap that was counted (null for the
 * user's first link ever, or a break).
 */
async function recordLinkPace(userId, clientGapMs) {
    await ensureLinkPaceTables();
    // The previous served time, read and replaced in one statement: the subquery
    // in RETURNING sees the row as it was before this statement.
    const { rows } = await exports.pool.query(`INSERT INTO link_pace_last AS l (user_id, served_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET served_at = now()
     RETURNING (SELECT (extract(epoch FROM now() - p.served_at) * 1000)::bigint
                  FROM link_pace_last p WHERE p.user_id = $1) AS prev_ms`, [userId]);
    const serverGap = rows[0]?.prev_ms == null ? null : Number(rows[0].prev_ms);
    const valid = (g) => g !== null && Number.isFinite(g) && g > 0;
    const gap = valid(clientGapMs) ? Math.round(clientGapMs) : valid(serverGap) ? serverGap : null;
    if (gap === null)
        return null;
    const isBreak = gap > exports.LINK_PACE_BREAK_MS;
    await exports.pool.query(`INSERT INTO link_pace_daily (user_id, day, gaps, total_ms, min_ms, max_ms, breaks)
     VALUES ($1, (now() AT TIME ZONE $2)::date, $3, $4, $5, $5, $6)
     ON CONFLICT (user_id, day) DO UPDATE SET
       gaps     = link_pace_daily.gaps + EXCLUDED.gaps,
       total_ms = link_pace_daily.total_ms + EXCLUDED.total_ms,
       min_ms   = LEAST(link_pace_daily.min_ms, EXCLUDED.min_ms),
       max_ms   = GREATEST(link_pace_daily.max_ms, EXCLUDED.max_ms),
       breaks   = link_pace_daily.breaks + EXCLUDED.breaks,
       updated_at = now()`, [userId, LINK_PACE_TZ, isBreak ? 0 : 1, isBreak ? 0 : gap, isBreak ? null : gap, isBreak ? 1 : 0]);
    return isBreak ? null : gap;
}
/** One user's daily averages, newest day first. */
async function getUserLinkPace(userId, days = 30) {
    await ensureLinkPaceTables();
    const { rows } = await exports.pool.query(`SELECT day::text AS day, gaps, total_ms, min_ms, max_ms, breaks
       FROM link_pace_daily WHERE user_id = $1 ORDER BY day DESC LIMIT $2`, [userId, days]);
    const sec = (ms) => (ms == null ? null : Math.round(Number(ms) / 100) / 10);
    return rows.map((r) => ({
        day: r.day,
        avgSec: r.gaps > 0 ? sec(Number(r.total_ms) / r.gaps) : null,
        gaps: r.gaps,
        minSec: sec(r.min_ms),
        maxSec: sec(r.max_ms),
        breaks: r.breaks,
    }));
}
// Every link a user has clicked (opened), newest first — for the admin viewer.
async function getUserClicks(userId, 
/** One genre's products (the admin's switch); every click when omitted. */
products) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, platform, search_query, clicked_at
       FROM clicked_link
      WHERE user_id = $1 AND ($2::text[] IS NULL OR product = ANY($2::text[]))
      ORDER BY clicked_at DESC`, [userId, products?.length ? products : null]);
    return rows.map((r) => ({
        url: r.url,
        platform: r.platform,
        search_query: r.search_query,
        clicked_at: r.clicked_at ? new Date(r.clicked_at).toISOString() : '',
    }));
}
// Remove EVERY click this user made — each link they clicked regains one click of
// quota (its distinct-user count drops by one). Used to undo an unverified user's
// clicks so their (unverified) engagement doesn't retire links. Returns rows removed.
async function removeAllUserClicks(userId) {
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query('DELETE FROM clicked_link WHERE user_id = $1', [userId]);
    return rowCount ?? 0;
}
// ── Verify-links staging list ────────────────────────────────────────────────
// Channel-scraped links (from scrape_channels.py) that must be verified before
// they join the main pool. Independent of videos.json. Has no search rank — when
// merged they cluster by posted date only (date_only flag on the merged rows).
let ensuredVerifyLinks = null;
function ensureVerifyLinkTable() {
    if (!ensuredVerifyLinks) {
        ensuredVerifyLinks = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS verify_link (
          url           TEXT PRIMARY KEY,
          account       TEXT,
          platform      TEXT NOT NULL DEFAULT 'tiktok',
          view_count    BIGINT DEFAULT 0,
          heart_count   BIGINT DEFAULT 0,
          comment_count BIGINT DEFAULT 0,
          share_count   BIGINT DEFAULT 0,
          posted_date   TEXT,
          title         TEXT,
          -- The CHANNEL's bio, stamped on each of its links by the scraper. Shown
          -- in the verify table so a link can be judged without opening it.
          bio           TEXT,
          added_at      TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS bio TEXT;
        -- WHICH GENRE'S POOL A STAGED LINK IS FOR.
        --
        -- Staging used to be humanizer-only by assumption, and the merge stamped
        -- DEFAULT_GENRE on everything it wrote. That is wrong the moment a
        -- channel is added for cocodly: its videos would be verified, merged,
        -- and then filed in the humanizer pool where only humanizer comments are
        -- ever served on them.
        --
        -- NULL reads as DEFAULT_GENRE, the same convention the pool uses, so
        -- every row staged before this stays correct without being rewritten.
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS genre TEXT;
        -- A link from a KEYWORD SEARCH (the Control Center upload) that the
        -- title check judged unrelated: staged here instead of going straight
        -- into the pool. It keeps its keyword and rank, so verifying it by hand
        -- puts it in the SEARCH clusters, not the posted-date ones. 0/NULL is a
        -- channel-harvested link, which merges date-only as before.
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS search_query TEXT;
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS search_rank INT;
        -- A hand-added channel belongs to a genre, and its videos inherit it.
        -- This is where the genre of a staged link actually comes from: nobody
        -- types it per link, they type it once per channel.
        ALTER TABLE extra_channel ADD COLUMN IF NOT EXISTS genre TEXT;

        -- Channels somebody asked for by hand, which no link in the pool names.
        --
        -- Every other channel we know about is INFERRED from links we already
        -- hold, so a channel we have never scraped cannot be reached: it is not
        -- in the ranking, so the extract pass never visits it, so it never gets
        -- links, so it is never in the ranking. This table is the way in.
        --
        -- Keyed by SITE AND HANDLE, the same key the ranking uses: 98 of our
        -- handles exist on more than one site, and adding @x on Instagram must
        -- not silently mean @x on TikTok.
        CREATE TABLE IF NOT EXISTS extra_channel (
          site     TEXT NOT NULL,
          handle   TEXT NOT NULL,
          -- Why it was added. Free text, shown in the table; a channel nobody
          -- remembers adding is a channel nobody dares remove.
          note     TEXT,
          added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (site, handle)
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredVerifyLinks = null;
            throw e;
        });
    }
    return ensuredVerifyLinks;
}
/**
 * Add a channel by hand.
 *
 * Adding one twice keeps the first note and UPDATES the genre: re-adding is how
 * somebody corrects a channel filed under the wrong one, and the old DO NOTHING
 * made that impossible from the page.
 */
async function addExtraChannel(site, handle, note, genre = config_1.DEFAULT_GENRE) {
    await ensureVerifyLinkTable();
    const g = (0, config_1.isGenre)(genre) ? genre : config_1.DEFAULT_GENRE;
    const { rowCount } = await exports.pool.query(`INSERT INTO extra_channel (site, handle, note, genre) VALUES ($1, $2, $3, $4)
     -- DO UPDATE on the genre, not DO NOTHING. Re-adding a channel is how
     -- somebody corrects a mistake, and refusing silently would leave it filed
     -- under the wrong genre with no way to say so from the page.
     ON CONFLICT (site, handle) DO UPDATE SET genre = EXCLUDED.genre`, [site, handle.replace(/^@/, '').trim().toLowerCase(), note.trim() || null, g]);
    return (rowCount ?? 0) > 0;
}
/**
 * Forget a hand-added channel.
 *
 * Only removes the ROW. Links already scraped from it stay in the pool and keep
 * being served, and the channel keeps appearing in the ranking on their
 * strength — which is right: removing it here says "stop treating this as one
 * I asked for", not "throw away the work".
 */
async function removeExtraChannel(site, handle) {
    await ensureVerifyLinkTable();
    const { rowCount } = await exports.pool.query('DELETE FROM extra_channel WHERE site = $1 AND handle = $2', [site, handle.replace(/^@/, '').trim().toLowerCase()]);
    return (rowCount ?? 0) > 0;
}
/** Every hand-added channel, newest first. */
async function getExtraChannels() {
    await ensureVerifyLinkTable();
    const { rows } = await exports.pool.query('SELECT site, handle, note, genre, added_at FROM extra_channel ORDER BY added_at DESC');
    return rows.map((r) => ({
        site: r.site,
        handle: r.handle,
        note: r.note,
        genre: (0, config_1.isGenre)(r.genre) ? r.genre : config_1.DEFAULT_GENRE,
        addedAt: new Date(r.added_at).toISOString(),
    }));
}
// Bulk upsert uploaded rows (the client sends chunks). Returns rows written.
// Upsert channel-scraped links into the verify staging list. A URL that is
// already staged is UPDATED rather than inserted twice: its view/heart/comment/
// share counts are refreshed from the new upload, but only with a valid positive
// value — a scrape that momentarily returned 0 (or a blank title/date) never
// wipes a real value already stored.
async function saveVerifyLinks(rows) {
    const clean = rows
        .map((r) => ({
        url: String(r?.url ?? '').trim(),
        account: r?.account != null ? String(r.account).slice(0, 120) : null,
        view_count: Number(r?.view_count) || 0,
        heart_count: Number(r?.heart_count) || 0,
        comment_count: Number(r?.comment_count) || 0,
        share_count: Number(r?.share_count) || 0,
        posted_date: r?.posted_date != null ? String(r.posted_date).slice(0, 60) : null,
        title: r?.title != null ? String(r.title).slice(0, 500) : null,
        bio: r?.bio != null ? String(r.bio).slice(0, 500) : null,
        genre: (0, config_1.isGenre)(r?.genre) ? r.genre : config_1.DEFAULT_GENRE,
        search_query: r?.search_query != null ? String(r.search_query).slice(0, 200) : null,
        search_rank: Math.max(0, Math.trunc(Number(r?.search_rank) || 0)),
    }))
        .filter((r) => r.url.startsWith('http'));
    if (clean.length === 0)
        return 0;
    await ensureVerifyLinkTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO verify_link (url, account, platform, view_count, heart_count, comment_count, share_count, posted_date, title, bio, genre, search_query, search_rank)
     SELECT * FROM unnest($1::text[], $2::text[], $10::text[], $3::bigint[], $4::bigint[], $5::bigint[], $6::bigint[], $7::text[], $8::text[], $9::text[], $11::text[], $12::text[], $13::int[])
     ON CONFLICT (url) DO UPDATE SET
       account       = COALESCE(NULLIF(EXCLUDED.account, ''), verify_link.account),
       platform      = EXCLUDED.platform,
       view_count    = CASE WHEN EXCLUDED.view_count    > 0 THEN EXCLUDED.view_count    ELSE verify_link.view_count    END,
       heart_count   = CASE WHEN EXCLUDED.heart_count   > 0 THEN EXCLUDED.heart_count   ELSE verify_link.heart_count   END,
       comment_count = CASE WHEN EXCLUDED.comment_count > 0 THEN EXCLUDED.comment_count ELSE verify_link.comment_count END,
       share_count   = CASE WHEN EXCLUDED.share_count   > 0 THEN EXCLUDED.share_count   ELSE verify_link.share_count   END,
       posted_date   = COALESCE(NULLIF(EXCLUDED.posted_date, ''), verify_link.posted_date),
       title         = COALESCE(NULLIF(EXCLUDED.title, ''), verify_link.title),
       bio           = COALESCE(NULLIF(EXCLUDED.bio, ''), verify_link.bio),
       -- Set, never cleared: a re-stage that did not say which genre must not
       -- blank one that is already right.
       genre         = COALESCE(NULLIF(EXCLUDED.genre, ''), verify_link.genre),
       -- A search upload's keyword and rank; a channel re-stage (no rank) keeps them.
       search_query  = CASE WHEN EXCLUDED.search_rank > 0 THEN EXCLUDED.search_query ELSE verify_link.search_query END,
       search_rank   = CASE WHEN EXCLUDED.search_rank > 0 THEN EXCLUDED.search_rank ELSE verify_link.search_rank END`, [
        clean.map((r) => r.url), clean.map((r) => r.account),
        clean.map((r) => r.view_count), clean.map((r) => r.heart_count),
        clean.map((r) => r.comment_count), clean.map((r) => r.share_count),
        clean.map((r) => r.posted_date), clean.map((r) => r.title),
        clean.map((r) => r.bio),
        clean.map((r) => (0, config_1.platformFromUrl)(r.url)),
        clean.map((r) => r.genre),
        clean.map((r) => r.search_query),
        clean.map((r) => r.search_rank),
    ]);
    return rowCount ?? 0;
}
function mapVerifyRow(r) {
    return {
        url: String(r.url),
        account: r.account != null ? String(r.account) : null,
        platform: String(r.platform ?? 'tiktok'),
        genre: (0, config_1.isGenre)(r.genre) ? r.genre : config_1.DEFAULT_GENRE,
        view_count: Number(r.view_count) || 0,
        heart_count: Number(r.heart_count) || 0,
        comment_count: Number(r.comment_count) || 0,
        share_count: Number(r.share_count) || 0,
        posted_date: r.posted_date != null ? String(r.posted_date) : null,
        title: r.title != null ? String(r.title) : null,
        bio: r.bio != null ? String(r.bio) : null,
        search_query: r.search_query != null ? String(r.search_query) : null,
        search_rank: Number(r.search_rank) || 0,
    };
}
// Build the WHERE predicate for a page of verify links, plus its parameters.
//
// A "title" counts as present only when it is non-null AND not blank, so CSV rows
// with an empty title column read as untitled rather than titled-with-''. The
// channel filter is matched case-insensitively and de-duplicated, mirroring the
// channel picker that produces it.
//
// Returned as a bare predicate (not "WHERE …") because the count query embeds it
// inside COUNT(*) FILTER (WHERE …).
/**
 * The platform of a verify row, IN SQL, read from its URL.
 *
 * Deliberately not the stored `platform` column. That column is whatever the
 * uploader or scraper put there, and it has been wrong before — 504 pool rows
 * were Instagram links labelled tiktok, which is how Instagram links ended up
 * in the rank clusters. The URL is the only thing that cannot be mislabelled.
 *
 * Mirrors platformFromUrl() in lib/config.ts, rule for rule, including
 * "anything unrecognised is tiktok" — so the filter buckets a row exactly where
 * the rest of the app does.
 */
const VERIFY_PLATFORM_SQL = `
  CASE
    WHEN lower(url) LIKE '%instagram.com%' THEN 'instagram'
    WHEN lower(url) LIKE '%youtube.com%' OR lower(url) LIKE '%youtu.be%'
      THEN CASE WHEN lower(url) LIKE '%/shorts/%' THEN 'youtube_shorts'
                ELSE 'youtube_videos' END
    WHEN lower(url) LIKE '%reddit.com%' THEN 'reddit'
    ELSE 'tiktok'
  END`;
function verifyWhere(filter, accounts, platform = '', genre = '') {
    const conds = [];
    const params = [];
    if (filter === 'has')
        conds.push("title IS NOT NULL AND btrim(title) <> ''");
    else if (filter === 'none')
        conds.push("(title IS NULL OR btrim(title) = '')");
    const plat = String(platform ?? '').trim();
    if (plat) {
        params.push(plat);
        conds.push(`${VERIFY_PLATFORM_SQL} = $${params.length}`);
    }
    // COALESCED, not compared raw. Links staged before the column existed hold
    // NULL and belong to the default genre — the same reading mapVerifyRow
    // gives them — so filtering on 'humanizer' has to find them or the filter
    // hides most of the list.
    const gen = String(genre ?? '').trim();
    if (gen) {
        params.push(gen);
        conds.push(`COALESCE(NULLIF(genre, ''), '${config_1.DEFAULT_GENRE}') = $${params.length}`);
    }
    const accs = Array.from(new Set(accounts.map((a) => String(a ?? '').trim().toLowerCase()).filter(Boolean)));
    if (accs.length > 0) {
        params.push(accs);
        conds.push(`lower(account) = ANY($${params.length}::text[])`);
    }
    return { predicate: conds.length ? conds.join(' AND ') : 'TRUE', params };
}
async function getVerifyLinks(limit, offset, filter = 'all', accounts = [], platform = '', genre = '') {
    await ensureVerifyLinkTable();
    const { predicate, params } = verifyWhere(filter, accounts, platform, genre);
    const [pageRes, cntRes] = await Promise.all([
        exports.pool.query(
        // GROUPED BY CHANNEL. A channel is judged as a whole — from its bio and
        // what it posts — so its links have to arrive together instead of being
        // interleaved with everyone else's by upload time.
        //
        // Channels are ordered by when their FIRST link was staged, not
        // alphabetically: that keeps the list in the order the uploads arrived,
        // which is the order the admin is working through, while still putting
        // each channel's links in one run. A channel wider than a page continues
        // onto the next one under the same heading.
        `SELECT url, account, platform, genre, view_count, heart_count, comment_count, share_count, posted_date, title, bio, search_query, search_rank
         FROM (
           SELECT *, min(added_at) OVER (PARTITION BY lower(coalesce(account, ''))) AS chan_first
             FROM verify_link WHERE ${predicate}
         ) t
        ORDER BY chan_first, lower(coalesce(account, '')), added_at, url
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]),
        // One row per filter state: the filtered count drives the pager, the
        // unfiltered one keeps "Clean the WHOLE list" honest while a filter is on.
        exports.pool.query(`SELECT (COUNT(*) FILTER (WHERE ${predicate}))::int AS n,
              COUNT(*)::int AS total_all
         FROM verify_link`, params),
    ]);
    const c = cntRes.rows[0];
    return { rows: pageRes.rows.map(mapVerifyRow), total: c?.n ?? 0, totalAll: c?.total_all ?? 0 };
}
async function getVerifyLinksByUrls(urls) {
    if (urls.length === 0)
        return [];
    await ensureVerifyLinkTable();
    const { rows } = await exports.pool.query(`SELECT url, account, platform, genre, view_count, heart_count, comment_count, share_count, posted_date, title, bio, search_query, search_rank
       FROM verify_link WHERE url = ANY($1::text[])`, [urls]);
    return rows.map(mapVerifyRow);
}
/**
 * How many verify links each platform holds, by URL.
 *
 * Counted rather than assumed so the filter can show the numbers: a dropdown
 * offering Instagram when there are no Instagram links is a filter that
 * silently empties the page.
 */
async function getVerifyPlatformCounts(genre = '') {
    await ensureVerifyLinkTable();
    // COUNTED IN THE GENRE THE TABLE SHOWS. Counted across every genre, the
    // dropdown offered TikTok (286,484) on a Humanizer page with no rows at all —
    // the links were real, just staged under other genres.
    const { rows } = genre
        ? await exports.pool.query(`SELECT ${VERIFY_PLATFORM_SQL} AS p, COUNT(*)::int AS n FROM verify_link
          WHERE COALESCE(NULLIF(genre, ''), '${config_1.DEFAULT_GENRE}') = $1 GROUP BY 1`, [genre])
        : await exports.pool.query(`SELECT ${VERIFY_PLATFORM_SQL} AS p, COUNT(*)::int AS n FROM verify_link GROUP BY 1`);
    const out = {};
    for (const r of rows)
        out[r.p] = r.n;
    return out;
}
/**
 * How many verify links each genre holds.
 *
 * Same reason as the platform counts: the dropdown shows the numbers, so an
 * option that would empty the page says so before it is picked. NULL counts as
 * the default genre, matching both mapVerifyRow and the filter predicate — a
 * link staged before the column existed is a humanizer link, not a link with no
 * genre.
 */
async function getVerifyGenreCounts() {
    await ensureVerifyLinkTable();
    const { rows } = await exports.pool.query(`SELECT COALESCE(NULLIF(genre, ''), '${config_1.DEFAULT_GENRE}') AS g, COUNT(*)::int AS n
       FROM verify_link GROUP BY 1`);
    const out = {};
    for (const r of rows)
        out[r.g] = r.n;
    return out;
}
/** Distinct channels in the verify list, with how many links each still has. */
async function getVerifyAccounts(
/** Only links staged in this genre; every genre when omitted. */
genre) {
    await ensureVerifyLinkTable();
    const g = genre && (0, config_1.isGenre)(genre) ? genre : null;
    const { rows } = await exports.pool.query(`SELECT account, MIN(platform) AS platform, COUNT(*)::int AS n
       FROM verify_link
      WHERE account IS NOT NULL AND btrim(account) <> ''
        AND ($1::text IS NULL OR COALESCE(NULLIF(genre, ''), '${config_1.DEFAULT_GENRE}') = $1::text)
      GROUP BY account
      ORDER BY n DESC, account`, [g]);
    return rows.map((r) => ({ account: r.account, platform: r.platform || 'tiktok', n: r.n }));
}
/** Every verify link belonging to one channel — the whole channel, not one page. */
async function getVerifyLinksByAccount(account) {
    return getVerifyLinksByAccounts([account]);
}
/**
 * Every verify link belonging to ANY of these channels, across all pages.
 *
 * One query for the whole selection rather than one per channel: merging a
 * search's worth of channels is the point of multi-select, and N round trips
 * would make a 40-channel merge crawl.
 */
async function getVerifyLinksByAccounts(accounts) {
    const clean = Array.from(new Set(accounts.map((a) => String(a ?? '').trim().toLowerCase()).filter(Boolean)));
    if (clean.length === 0)
        return [];
    await ensureVerifyLinkTable();
    const { rows } = await exports.pool.query(`SELECT url, account, platform, genre, view_count, heart_count, comment_count, share_count, posted_date, title, bio, search_query, search_rank
       FROM verify_link WHERE lower(account) = ANY($1::text[])`, [clean]);
    return rows.map(mapVerifyRow);
}
async function deleteVerifyLinks(urls) {
    if (urls.length === 0)
        return 0;
    await ensureVerifyLinkTable();
    const { rowCount } = await exports.pool.query('DELETE FROM verify_link WHERE url = ANY($1::text[])', [urls]);
    return rowCount ?? 0;
}
// Every URL currently in the verify-links staging list (lightweight — url only).
function getAllVerifyLinkUrls() {
    // Watched: 369k URLs that a channel harvest asks for once per batch. Read
    // again only when the staging list was actually written.
    return (0, poolCache_1.watched)('verifyUrls', {
        tables: ['verify_link'],
        checkMs: poolCache_1.TTL.blocked,
        load: async () => {
            await ensureVerifyLinkTable();
            const { rows } = await exports.pool.query('SELECT url FROM verify_link');
            return rows.map((r) => r.url);
        },
    });
}
/** Which of THESE urls are waiting in the staging list — for a caller holding a handful. */
async function getVerifyLinkUrlsAmong(urls) {
    const clean = Array.from(new Set(urls.filter(Boolean)));
    if (clean.length === 0)
        return [];
    await ensureVerifyLinkTable();
    const out = [];
    for (let i = 0; i < clean.length; i += 5000) {
        const { rows } = await exports.pool.query('SELECT url FROM verify_link WHERE url = ANY($1::text[])', [clean.slice(i, i + 5000)]);
        for (const r of rows)
            out.push(r.url);
    }
    return out;
}
/** Staged url → the genre it was staged under (its channel's). */
async function getVerifyLinkGenres() {
    await ensureVerifyLinkTable();
    const { rows } = await exports.pool.query('SELECT url, genre FROM verify_link');
    return new Map(rows.map((r) => [r.url, (0, config_1.isGenre)(r.genre) ? r.genre : config_1.DEFAULT_GENRE]));
}
// Wipe the entire verify-links staging list. Returns how many rows were removed.
async function clearVerifyLinks() {
    await ensureVerifyLinkTable();
    const { rowCount } = await exports.pool.query('DELETE FROM verify_link');
    return rowCount ?? 0;
}
// ── Proving a worker owns their TikTok account ──────────────────────────
//
// One row per worker, written when the check runs. It stores the ANSWER and
// the evidence behind it: which account, how old, what they actually
// commented, and on which video — so a decision can be re-read months later
// without re-running anything, and so rotating the video does not invalidate
// the people already through.
//
// See lib/tiktokVerify.ts for what the statuses mean.
let ensuredTiktokVerify = null;
function ensureTiktokVerifyTable() {
    if (!ensuredTiktokVerify) {
        ensuredTiktokVerify = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS tiktok_verification (
          user_id      TEXT PRIMARY KEY,
          handle       TEXT NOT NULL,
          status       TEXT NOT NULL,
          uid          TEXT,
          account_at   TIMESTAMPTZ,
          age_days     INT,
          comment_text TEXT,
          video_url    TEXT,
          checked_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- The admin list shows who is still waiting, which is a scan of the
        -- ones that are NOT ok.
        CREATE INDEX IF NOT EXISTS tiktok_verification_status_idx
          ON tiktok_verification (status);
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredTiktokVerify = null;
            throw e;
        });
    }
    return ensuredTiktokVerify;
}
async function getTiktokVerification(userId) {
    await ensureTiktokVerifyTable();
    const { rows } = await exports.pool.query(`SELECT handle, status, uid, account_at::text AS account_at, age_days,
            comment_text, video_url, checked_at::text AS checked_at
       FROM tiktok_verification WHERE user_id = $1`, [userId]);
    const r = rows[0];
    if (!r)
        return null;
    return {
        handle: String(r.handle ?? ''),
        status: String(r.status ?? ''),
        uid: r.uid ?? null,
        accountAt: r.account_at ?? null,
        ageDays: r.age_days ?? null,
        commentText: r.comment_text ?? null,
        videoUrl: r.video_url ?? null,
        checkedAt: String(r.checked_at ?? ''),
    };
}
/** Write the outcome, replacing whatever was there. */
async function saveTiktokVerification(userId, v) {
    await ensureTiktokVerifyTable();
    await exports.pool.query(`INSERT INTO tiktok_verification
       (user_id, handle, status, uid, account_at, age_days, comment_text, video_url, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (user_id) DO UPDATE SET
       handle = EXCLUDED.handle, status = EXCLUDED.status, uid = EXCLUDED.uid,
       account_at = EXCLUDED.account_at, age_days = EXCLUDED.age_days,
       comment_text = EXCLUDED.comment_text, video_url = EXCLUDED.video_url,
       checked_at = now()`, [userId, v.handle, v.status, v.uid, v.accountAt, v.ageDays, v.commentText, v.videoUrl]);
}
/** Everyone's verification, for the admin list. */
async function getTiktokVerifications() {
    await ensureTiktokVerifyTable();
    const { rows } = await exports.pool.query(`SELECT user_id, handle, status, uid, account_at::text AS account_at, age_days,
            comment_text, video_url, checked_at::text AS checked_at
       FROM tiktok_verification`);
    const out = {};
    for (const r of rows) {
        out[String(r.user_id)] = {
            handle: String(r.handle ?? ''),
            status: String(r.status ?? ''),
            uid: r.uid ?? null,
            accountAt: r.account_at ?? null,
            ageDays: r.age_days ?? null,
            commentText: r.comment_text ?? null,
            videoUrl: r.video_url ?? null,
            checkedAt: String(r.checked_at ?? ''),
        };
    }
    return out;
}
/**
 * The video workers must comment on, and where it is set.
 *
 * A SETTING, not a constant, because one video cannot serve forever: the
 * comment list is ranked and only a few hundred deep, so once it is busy a new
 * worker's comment stops being findable. Rotating to a fresh video fixes that,
 * and the rows above remember which video each worker was checked against.
 */
const VERIFY_VIDEO_KEY = 'verify_video_url';
async function getVerifyVideoUrl() {
    const v = await getAppState(VERIFY_VIDEO_KEY).catch(() => null);
    return (v ?? '').trim() || config_1.VERIFY_VIDEO_URL;
}
/**
 * How old a TikTok account must be, in days, before it may be used.
 *
 * A SETTING, because the right number is a judgement about the market rather
 * than a fact about the code: three months is where it starts, and the person
 * watching how many new accounts turn up is the one who should be able to move
 * it without a deploy.
 *
 * Clamped to something sane. Zero would switch the rule off while leaving the
 * page claiming to enforce it, and a number in the thousands would refuse
 * everybody — both are easier to type than to notice.
 */
const MIN_AGE_KEY = 'verify_min_account_age_days';
exports.MIN_AGE_FLOOR = 0;
exports.MIN_AGE_CEILING = 3650;
async function getMinAccountAgeDays() {
    const raw = await getAppState(MIN_AGE_KEY).catch(() => null);
    const n = Number(raw);
    if (!Number.isFinite(n) || n < exports.MIN_AGE_FLOOR || n > exports.MIN_AGE_CEILING) {
        return config_1.VERIFY_MIN_AGE_DAYS;
    }
    return Math.floor(n);
}
async function setMinAccountAgeDays(days) {
    const n = Math.floor(Number(days));
    if (!Number.isFinite(n) || n < exports.MIN_AGE_FLOOR || n > exports.MIN_AGE_CEILING) {
        throw new Error(`The minimum age must be between ${exports.MIN_AGE_FLOOR} and ${exports.MIN_AGE_CEILING} days.`);
    }
    await setAppState(MIN_AGE_KEY, String(n));
    return n;
}
async function setVerifyVideoUrl(url) {
    const clean = String(url ?? '').trim();
    if (!/^https:\/\/(www\.)?tiktok\.com\/@[^/]+\/(video|photo)\/\d+/.test(clean)) {
        throw new Error('That is not a TikTok video link.');
    }
    await setAppState(VERIFY_VIDEO_KEY, clean);
    return clean;
}
// ── Per-user state snapshots (taken when marking a user paid, before reset) ───
// A frozen copy of the user's admin row keyed by the day, so past states can be
// retrieved after payments reset the running counters.
let ensuredSnapshot = null;
function ensureSnapshotTable() {
    if (!ensuredSnapshot) {
        ensuredSnapshot = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS user_snapshot (
          id         BIGSERIAL PRIMARY KEY,
          user_id    TEXT NOT NULL,
          day        TEXT NOT NULL,
          snapshot   JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS user_snapshot_user_idx ON user_snapshot (user_id, created_at DESC);
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredSnapshot = null;
            throw e;
        });
    }
    return ensuredSnapshot;
}
async function saveUserSnapshot(userId, day, snapshot) {
    await ensureSnapshotTable();
    const { rows } = await exports.pool.query('INSERT INTO user_snapshot (user_id, day, snapshot) VALUES ($1, $2, $3::jsonb) RETURNING id', [userId, day, JSON.stringify(snapshot)]);
    return rows[0]?.id ?? 0;
}
// The most recent snapshot per user (for the admin list's "past states" label).
async function getLatestSnapshotByUser() {
    await ensureSnapshotTable();
    const { rows } = await exports.pool.query(`SELECT DISTINCT ON (user_id) user_id, day, created_at::text AS created_at
     FROM user_snapshot ORDER BY user_id, created_at DESC`);
    const out = {};
    for (const r of rows)
        out[r.user_id] = { day: r.day, created_at: r.created_at };
    return out;
}
// The saved snapshots for a user (newest first) — id, day, when.
async function getUserSnapshots(userId) {
    await ensureSnapshotTable();
    const { rows } = await exports.pool.query('SELECT id, day, created_at::text AS created_at FROM user_snapshot WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    return rows.map((r) => ({ id: Number(r.id), day: r.day, created_at: r.created_at }));
}
async function getUserSnapshot(id) {
    await ensureSnapshotTable();
    const { rows } = await exports.pool.query('SELECT day, created_at::text AS created_at, snapshot FROM user_snapshot WHERE id = $1', [id]);
    const r = rows[0];
    return r ? { day: r.day, created_at: r.created_at, snapshot: r.snapshot } : null;
}
// URLs that have been clicked by at least `threshold` distinct users. Because of
// the UNIQUE (user_id, url) constraint, one row per user, so COUNT(*) == distinct
// users. These are retired for everyone.
async function getRetiredUrls(threshold) {
    if (threshold <= 0)
        return [];
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url FROM clicked_link
     GROUP BY url
     HAVING COUNT(*) >= $1`, [threshold]);
    return rows.map((r) => r.url);
}
// Distinct-user click count per URL (one clicked_link row per user, so COUNT(*)
// == distinct users). Used by the admin links page to show each link's progress
// toward the retire-after-N-users quota and to list "finished" (retired) links.
function getClickCountsByUrl() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    //
    // WATCHED, AND BROUGHT UP TO DATE BY ID. A click only ever ADDS a row, so
    // between full loads the counts are refreshed for just the links clicked
    // since (clicked_link.id > the last one seen). An un-click or a reset is a
    // delete, and a delete sends this back to the full load.
    return (0, poolCache_1.watched)('clickCounts', {
        tables: ['clicked_link'],
        checkMs: poolCache_1.TTL.clicks,
        load: async () => {
            const top = await clickTopId();
            const v = await getClickCountsByUrlUncached();
            clickMarks.clickCounts = top;
            return v;
        },
        delta: async (prev, ch) => {
            const c = ch.clicked_link;
            if (!c || c.upd || c.del || clickMarks.clickCounts === undefined)
                return null;
            const top = await clickTopId();
            const { rows } = await exports.pool.query(`SELECT cl.url, COUNT(*)::int AS n
           FROM clicked_link cl
          WHERE cl.url IN (SELECT url FROM clicked_link WHERE id > $2)
            AND cl.user_id NOT IN (
                  SELECT id FROM "user" WHERE lower(email) = ANY($1::text[])
                )
          GROUP BY cl.url`, [config_1.CLICK_EXCLUDED_EMAILS, clickMarks.clickCounts - CLICK_ID_MARGIN]);
            for (const r of rows)
                prev[r.url] = r.n;
            clickMarks.clickCounts = top;
            return prev;
        },
    });
}
/**
 * Click counts for the links that COULD be retired - the only thing the worker feeds
 * use click counts for.
 *
 * No link retires below RETIRE_COUNT_FLOOR users (retireThreshold never goes under it),
 * so a link with fewer is irrelevant to them. The database does the filtering
 * (HAVING), and a few thousand rows come back instead of every link anyone has
 * ever opened.
 */
exports.RETIRE_COUNT_FLOOR = Math.min(config_1.RETIRE_AFTER_USERS, config_1.INSTAGRAM_RETIRE_AFTER_USERS, config_1.RETIRE_MIN_TIKTOK_YT);
async function getRetiringClickCounts() {
    // The lowest number of users any platform's retirement rule can retire at, so a rule edited
    // below the old floor of 5 still sees the links it now retires.
    const eff = await getEffectivePlatformLimits().catch(() => null);
    const floor = Math.min(exports.RETIRE_COUNT_FLOOR, (0, config_1.minRetireFloor)(eff?.retireTable));
    return (0, poolCache_1.cached)(`retiringClickCounts:${floor}`, poolCache_1.TTL.clicks, async () => {
        await ensureClickedTable();
        const { rows } = await exports.pool.query(`SELECT cl.url, COUNT(*)::int AS n
         FROM clicked_link cl
        WHERE cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
        GROUP BY cl.url
       HAVING COUNT(*) >= $2`, [config_1.CLICK_EXCLUDED_EMAILS, floor]);
        const out = {};
        for (const r of rows)
            out[r.url] = r.n;
        return out;
    });
}
/** The newest click id each click-count read is complete up to. */
const clickMarks = {};
/**
 * Ids are handed out when a click is written and seen when it commits, so two
 * clicks can surface out of order. Re-reading the last few thousand ids covers
 * that; a link counted twice is simply set to the same number twice.
 */
const CLICK_ID_MARGIN = 5000;
async function clickTopId() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT COALESCE(max(id), 0)::text AS id FROM clicked_link');
    return Number(rows[0]?.id ?? 0);
}
async function getClickCountsByUrlUncached() {
    await ensureClickedTable();
    // Exclude debug/admin accounts so their test clicks don't count toward the
    // retire quota (or the admin "clicked by" count).
    const { rows } = await exports.pool.query(`SELECT cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.user_id NOT IN (
              SELECT id FROM "user" WHERE lower(email) = ANY($1::text[])
            )
      GROUP BY cl.url`, [config_1.CLICK_EXCLUDED_EMAILS]);
    const out = {};
    for (const r of rows)
        out[r.url] = r.n;
    return out;
}
/**
 * Every clicked link, with its click count and its latest comment scan.
 *
 * `lastClick` is here for one reason, and it is the difference between a number
 * that means something and one that does not: a scan taken BEFORE the last click
 * could not have seen the comment that click was meant to produce, so counting
 * it would report "nobody comments on this channel" about a channel nobody had
 * looked at recently. The caller drops those; see lib/commentYield.
 *
 * Admin/debug accounts are excluded from the click count exactly as
 * getClickCountsByUrl excludes them, or our own test clicks would be counted as
 * work that produced no comment.
 */
async function getClickScanByUrl() {
    await ensureClickedTable();
    // The two instants come back as epoch milliseconds, computed by Postgres, so
    // the comparison that decides freshness is arithmetic on two numbers from the
    // same clock — no Date parsing, no timezone, no string ordering.
    const { rows } = await exports.pool.query(`SELECT c.url,
            c.n,
            (EXTRACT(EPOCH FROM c.last_click) * 1000)::bigint   AS last_click,
            s.our_count,
            (EXTRACT(EPOCH FROM s.scanned_at) * 1000)::bigint   AS scanned_at,
            s.read_count,
            s.complete
       FROM (
         SELECT url, COUNT(*)::int AS n, MAX(clicked_at) AS last_click
           FROM clicked_link
          WHERE user_id NOT IN (
                  SELECT id FROM "user" WHERE lower(email) = ANY($1::text[])
                )
          GROUP BY url
       ) c
       LEFT JOIN link_comment_scan s ON s.url = c.url`, [config_1.CLICK_EXCLUDED_EMAILS]);
    return rows.map((r) => ({
        url: r.url,
        clicks: r.n,
        lastClick: Number(r.last_click),
        ourCount: r.our_count,
        scannedAt: r.scanned_at === null ? null : Number(r.scanned_at),
        readCount: r.read_count,
        complete: r.complete === true,
    }));
}
/**
 * Which of our products were found on each scanned link, and how many of each.
 *
 * The scan's `our_count` says how many of our comments are on a video; this says
 * WHICH, and a channel carrying only one product is a different problem from a
 * channel carrying none.
 */
async function getProductCommentCounts() {
    var _a;
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, product, COUNT(*)::int AS n
       FROM link_product_comment
      GROUP BY url, product`);
    const out = {};
    for (const r of rows)
        (out[_a = r.url] ?? (out[_a] = {}))[r.product] = r.n;
    return out;
}
/**
 * Our product comments on a set of links, verbatim.
 *
 * The counts say how many; this says what they actually are, which is the only
 * way to tell a real recommendation from a bare product name posted by a bot.
 * Fetched for a set of URLs rather than for the pool because the text is only
 * ever wanted for one channel at a time.
 */
async function getProductCommentsForUrls(urls) {
    var _a;
    if (urls.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, product, rank, likes, username, text
       FROM link_product_comment
      WHERE url = ANY($1::text[])
      ORDER BY url, rank`, [urls]);
    const out = {};
    for (const r of rows) {
        ;
        (out[_a = r.url] ?? (out[_a] = [])).push({
            product: r.product,
            rank: r.rank,
            likes: r.likes,
            username: r.username,
            text: r.text,
        });
    }
    return out;
}
/**
 * How many links each platform has had its comments read on.
 *
 * Reported beside the yield table because the answer is currently "TikTok only":
 * the extraction reads TikTok's comment endpoint, so an Instagram or YouTube
 * channel has no comment data at all and is absent from the table. A table that
 * quietly contained one platform would be read as "the others are fine".
 */
async function getScanCountsByPlatform() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT COUNT(*) FILTER (WHERE url ILIKE '%tiktok.com%')::int    AS tiktok,
            COUNT(*) FILTER (WHERE url ILIKE '%instagram.com%')::int AS instagram,
            COUNT(*) FILTER (WHERE url ILIKE '%youtube.com%'
                                OR url ILIKE '%youtu.be%')::int      AS youtube
       FROM link_comment_scan`);
    const r = rows[0] ?? { tiktok: 0, instagram: 0, youtube: 0 };
    return { tiktok: r.tiktok, instagram: r.instagram, youtube: r.youtube };
}
// ── One-time backfill: stamp `product` on clicks recorded before the column ──
// Pre-existing rows have no product. This attributes them to whatever product the
// user was assigned to at backfill time — the click-time product wasn't recorded
// back then, and the old JOIN-based query assumed the same thing, so this
// preserves the historical numbers rather than changing them.
//
// It only ever touches rows that predate the `product` column. New clicks are
// stamped with the product whose COMMENT WAS SERVED (see recordClick); user↔product
// assignment no longer exists, so nothing new can land here un-stamped-and-fillable.
let backfilledClickProduct = null;
function backfillClickProducts() {
    if (!backfilledClickProduct) {
        backfilledClickProduct = (async () => {
            // Instant thanks to the partial index; matches nothing after the first run.
            const { rowCount } = await exports.pool.query('SELECT 1 FROM clicked_link WHERE product IS NULL LIMIT 1');
            if (!rowCount)
                return;
            await exports.pool.query(`UPDATE clicked_link cl
            SET product = up.product
           FROM user_product up
          WHERE cl.product IS NULL AND up.user_id = cl.user_id`);
        })().catch((e) => {
            backfilledClickProduct = null; // let a later request retry
            throw e;
        });
    }
    return backfilledClickProduct;
}
// Distinct-user click count per URL, scoped to ONE product — only clicks that
// were MADE FOR `product` count (the stamp on the row, not the clicker's current
// assignment). Retirement is computed per product, so a link retired for one
// product's users stays available to another's, and each product's tally moves
// only when someone clicks for that product.
async function getClickCountsByUrlForProduct(product) {
    // No product assigned (legacy user) → fall back to the global count.
    if (!product)
        return getClickCountsByUrl();
    await Promise.all([ensureClickedTable(), ensureAdminTables()]);
    await backfillClickProducts().catch(() => { });
    // Counted on the click's OWN product stamp, so each product's tally is
    // independent and unaffected by users being reassigned later.
    const { rows } = await exports.pool.query(`SELECT cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.product = $1
        AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($2::text[]))
      GROUP BY cl.url`, [product, config_1.CLICK_EXCLUDED_EMAILS]);
    const out = {};
    for (const r of rows)
        out[r.url] = r.n;
    return out;
}
// Distinct-user click counts per URL, grouped by product — { product: { url: n } }.
// Used by the admin links page so retirement can be inspected per product.
function getClickCountsByProductAndUrl() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    // Watched and refreshed by id, exactly as getClickCountsByUrl is.
    return (0, poolCache_1.watched)('clickCountsByProduct', {
        tables: ['clicked_link'],
        checkMs: poolCache_1.TTL.clicks,
        load: async () => {
            const top = await clickTopId();
            const v = await getClickCountsByProductAndUrlUncached();
            clickMarks.clickCountsByProduct = top;
            return v;
        },
        delta: async (prev, ch) => {
            var _a;
            const c = ch.clicked_link;
            if (!c || c.upd || c.del || clickMarks.clickCountsByProduct === undefined)
                return null;
            const top = await clickTopId();
            const { rows } = await exports.pool.query(`SELECT cl.product, cl.url, COUNT(*)::int AS n
           FROM clicked_link cl
          WHERE cl.product IS NOT NULL
            AND cl.url IN (SELECT url FROM clicked_link WHERE id > $2)
            AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
          GROUP BY cl.product, cl.url`, [config_1.CLICK_EXCLUDED_EMAILS, clickMarks.clickCountsByProduct - CLICK_ID_MARGIN]);
            for (const r of rows)
                (prev[_a = r.product] ?? (prev[_a] = {}))[r.url] = r.n;
            clickMarks.clickCountsByProduct = top;
            return prev;
        },
    });
}
async function getClickCountsByProductAndUrlUncached() {
    var _a;
    await Promise.all([ensureClickedTable(), ensureAdminTables()]);
    await backfillClickProducts().catch(() => { });
    const { rows } = await exports.pool.query(`SELECT cl.product, cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.product IS NOT NULL
        AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
      GROUP BY cl.product, cl.url`, [config_1.CLICK_EXCLUDED_EMAILS]);
    const out = {};
    for (const r of rows)
        (out[_a = r.product] ?? (out[_a] = {}))[r.url] = r.n;
    return out;
}
// ── "Unrelated to humanizers" flags ──────────────────────────────────────────
// Recorded when a user hits the "not related" button on a link. Does NOT count
// toward the click/retire quota, but hides the link from that user.
async function addUnrelatedLink(userId, url, platform) {
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO unrelated_link (user_id, url, platform) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, url) DO NOTHING`, [userId, url, platform]);
}
// Drop this user's click on a link (used when they mark it unrelated after
// opening it, so that click no longer counts toward the hourly/retire quota).
// The link stays hidden from them via the unrelated flag.
async function removeUserClick(userId, url) {
    await ensureClickedTable();
    await exports.pool.query('DELETE FROM clicked_link WHERE user_id = $1 AND url = $2', [userId, url]);
}
// URLs this user flagged as unrelated (so we can hide them from that user).
async function getUnrelatedUrls(userId) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url FROM unrelated_link WHERE user_id = $1', [userId]);
    return rows.map((r) => r.url);
}
// Admin: clear every "unrelated" flag on a URL (the link is actually fine).
// Returns how many flags were removed.
async function clearUnrelatedLink(url) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('unrelatedCounts');
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query('DELETE FROM unrelated_link WHERE url = $1', [url]);
    return rowCount ?? 0;
}
async function resolveGenres(urls, genre) {
    if (typeof genre === 'string')
        return urls.map(() => ((0, config_1.isGenre)(genre) ? genre : config_1.DEFAULT_GENRE));
    const index = genre ? null : await (0, videos_1.getPoolGenreIndex)();
    return urls.map((u) => {
        const g = genre ? genre(u) : index.get(u);
        return (0, config_1.isGenre)(g) ? g : config_1.DEFAULT_GENRE;
    });
}
async function blockLink(url, genre) {
    await blockLinks([url], genre);
}
// Admin: block many URLs at once (bulk "block all filtered"). Also clears any
// unrelated flags on them. Returns how many new blocks were added.
async function blockLinks(urls, genre, why) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('blockedUrls');
    // De-duplicated: DO UPDATE (below) refuses to touch one row twice in a
    // single statement, which DO NOTHING used to tolerate.
    const clean = Array.from(new Set(urls.map((u) => String(u).trim()).filter(Boolean)));
    if (clean.length === 0)
        return 0;
    await ensureClickedTable();
    const [genres, owners] = await Promise.all([
        resolveGenres(clean, genre),
        instagramOwnersFor(clean).catch(() => new Map()),
    ]);
    const accounts = clean.map((u) => owners.get(u) ?? null);
    // A repeat block of an already-blocked link still fills a missing owner, but
    // only a genuinely new row counts as "added" (xmax = 0 on an insert).
    const { rows } = await exports.pool.query(`INSERT INTO blocked_link (url, genre, account, reason, reason_note)
       SELECT x.url, x.genre, x.account, $4::text, $5::text
         FROM unnest($1::text[], $2::text[], $3::text[]) AS x(url, genre, account)
     ON CONFLICT (url, genre) DO UPDATE SET account = EXCLUDED.account
       WHERE blocked_link.account IS NULL AND EXCLUDED.account IS NOT NULL
     RETURNING (xmax = 0) AS inserted`, [clean, genres, accounts, why?.reason ?? null, why?.note ?? null]);
    await exports.pool.query('DELETE FROM unrelated_link WHERE url = ANY($1::text[])', [clean]).catch(() => { });
    return rows.filter((r) => r.inserted).length;
}
/**
 * The owner of each Instagram URL in `urls`, as far as it can be found.
 *
 * Cheapest first: the URL itself, the staged row's account (the verify page
 * blocks before it deletes, so the row is still there), the pool row's author,
 * and only then the post's embed page — bounded, so a bulk block cannot hang.
 * Anything still unknown stays NULL for the backfill script.
 */
async function instagramOwnersFor(urls) {
    const ig = urls.filter(igOwner_1.isInstagramUrl);
    const out = new Map();
    if (ig.length === 0)
        return out;
    for (const u of ig) {
        const h = (0, igOwner_1.instagramHandleFromUrl)(u);
        if (h)
            out.set(u, h);
    }
    let missing = ig.filter((u) => !out.has(u));
    if (missing.length) {
        await ensureVerifyLinkTable();
        const { rows } = await exports.pool.query('SELECT url, account FROM verify_link WHERE url = ANY($1::text[])', [missing]);
        for (const r of rows) {
            const h = (0, igOwner_1.normHandle)(r.account);
            if (h)
                out.set(r.url, h);
        }
        missing = missing.filter((u) => !out.has(u));
    }
    if (missing.length) {
        const want = new Set(missing);
        for (const v of await (0, videos_1.loadVideosJson)().catch(() => [])) {
            const u = String(v?.url ?? '');
            if (!want.has(u))
                continue;
            const h = (0, igOwner_1.normHandle)(v.author);
            if (h)
                out.set(u, h);
        }
        missing = missing.filter((u) => !out.has(u));
    }
    if (missing.length) {
        const found = await (0, igOwner_1.lookupInstagramOwners)(missing);
        found.forEach((h, u) => out.set(u, h));
    }
    return out;
}
/**
 * Every blocked Instagram link whose owner is known: url → handle.
 * Feeds the per-channel blocked counts in lib/channelRank.ts.
 */
async function getBlockedInstagramOwners() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT DISTINCT url, account FROM blocked_link WHERE account IS NOT NULL');
    const m = new Map();
    for (const r of rows) {
        const h = (0, igOwner_1.normHandle)(r.account);
        if (h)
            m.set(r.url, h);
    }
    return m;
}
// Admin: lift a permanent block (the link may appear again if it's in the pool).
// The block for the genre the pool files it under, unless one is named.
async function unblockLink(url, genre) {
    return unblockLinks([url], genre ?? ((await resolveGenres([url]))[0]));
}
function getScanCoverage() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    //
    // Watched: a scan rewrites one link's row and stamps it (scanned_at), so only
    // the links scanned since the last look are read again.
    return watchStamped('scanCoverage', 'link_comment_scan', poolCache_1.TTL.scan, getScanCoverageUncached, async (prev, mark) => {
        const { rows } = await exports.pool.query(`SELECT url, read_count, total_count, complete FROM link_comment_scan
        WHERE scanned_at > $1::timestamptz - ${DELTA_MARGIN}`, [mark]);
        for (const r of rows)
            prev[r.url] = { read: r.read_count, total: r.total_count, complete: r.complete };
    });
}
async function getScanCoverageUncached() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, read_count, total_count, complete FROM link_comment_scan');
    const out = {};
    for (const r of rows) {
        out[r.url] = { read: r.read_count, total: r.total_count, complete: r.complete };
    }
    return out;
}
/** Open a new run. One per press of the button. */
async function startScanRun(scopeKey, scopeLabel) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('INSERT INTO link_scan_run (scope_key, scope_label) VALUES ($1, $2) RETURNING id', [scopeKey.slice(0, 300), scopeLabel.slice(0, 300)]);
    return Number(rows[0].id);
}
/** URLs this RUN has already read, so it can resume without re-reading them. */
async function getScanRunUrls(runId) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url FROM link_scan_event WHERE run_id = $1', [runId]);
    return new Set(rows.map((r) => r.url));
}
// A long job asks "what has this run read so far?" on every one of its
// requests — 1,700 of them for a full extraction — and the answer only grows.
// So each instance keeps the set and reads just the links recorded since it
// last looked (link_scan_event rows are stamped and never rewritten).
const runUrlSets = new Map();
/** The links this run has read. Kept and topped up; do not modify the Set. */
async function getScanRunUrlsTopUp(runId) {
    await ensureClickedTable();
    const at = await dbNow();
    const have = runUrlSets.get(runId);
    if (!have) {
        const set = await getScanRunUrls(runId);
        // One job at a time is the rule; an old run's set is not worth its memory.
        runUrlSets.clear();
        runUrlSets.set(runId, { set, mark: at });
        return set;
    }
    const { rows } = await exports.pool.query(`SELECT url FROM link_scan_event
      WHERE run_id = $1 AND scanned_at > $2::timestamptz - ${DELTA_MARGIN}`, [runId, have.mark]);
    for (const r of rows)
        have.set.add(r.url);
    have.mark = at;
    return have.set;
}
/**
 * Fold one batch of results into a run.
 *
 * The per-product totals are merged IN SQL rather than read-modify-written here,
 * so two requests landing together cannot lose each other's counts.
 */
async function recordScanRunBatch(runId, rows) {
    if (rows.length === 0)
        return;
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO link_scan_event (run_id, url)
     SELECT $1, u FROM unnest($2::text[]) AS u
     ON CONFLICT (run_id, url) DO NOTHING`, [runId, rows.map((r) => r.url)]);
    const perProduct = {};
    for (const r of rows) {
        for (const [p, n] of Object.entries(r.products))
            perProduct[p] = (perProduct[p] ?? 0) + n;
    }
    await exports.pool.query(`UPDATE link_scan_run
        SET links           = links + $2,
            comments_read   = comments_read + $3,
            ours            = ours + $4,
            links_with_ours = links_with_ours + $5,
            per_product = COALESCE((
              SELECT jsonb_object_agg(k, v)
                FROM (
                  SELECT k, SUM(v)::int AS v FROM (
                    SELECT key AS k, value::int AS v FROM jsonb_each_text(per_product)
                    UNION ALL
                    SELECT key, value::int FROM jsonb_each_text($6::jsonb)
                  ) parts GROUP BY k
                ) merged
            ), '{}'::jsonb),
            updated_at = now()
      WHERE id = $1`, [
        runId,
        rows.length,
        rows.reduce((a, r) => a + r.readCount, 0),
        rows.reduce((a, r) => a + r.ourCount, 0),
        rows.filter((r) => r.ourCount > 0).length,
        JSON.stringify(perProduct),
    ]);
}
/**
 * Every run, newest first, for the history modal.
 *
 * Runs that read nothing are dropped: a press that was stopped immediately, or
 * one whose links were all unresolvable, is not a data point — plotting it would
 * put a zero in the trend that says nothing about the videos.
 */
async function getScanRuns(limit = 200) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT id, scope_key, scope_label, started_at, updated_at,
            links, comments_read, ours, links_with_ours, per_product
       FROM link_scan_run
      WHERE links > 0
      ORDER BY started_at DESC
      LIMIT $1`, [Math.max(1, Math.min(1000, limit))]);
    return rows.map((r) => ({
        id: Number(r.id),
        scopeKey: r.scope_key,
        scopeLabel: r.scope_label,
        startedAt: r.started_at.toISOString(),
        updatedAt: r.updated_at.toISOString(),
        links: r.links,
        commentsRead: r.comments_read,
        ours: r.ours,
        linksWithOurs: r.links_with_ours,
        perProduct: r.per_product ?? {},
    }));
}
/** URLs already scanned, so a resumed pass skips them. */
async function getScannedUrls(urls) {
    if (urls.length === 0)
        return new Set();
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url FROM link_comment_scan WHERE url = ANY($1::text[])', [urls]);
    return new Set(rows.map((r) => r.url));
}
/** Store one link's scan plus the product comments found on it. */
async function saveLinkScan(scan) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('scanCoverage');
    (0, poolCache_1.invalidate)('ourCountsByUrl');
    (0, poolCache_1.invalidate)('urlsWithOurs');
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO link_comment_scan
       (url, scanned_at, read_count, total_count, complete, our_count, best_rank,
        top_text, top_user, top_likes)
     VALUES ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (url) DO UPDATE SET
       scanned_at = now(), read_count = EXCLUDED.read_count,
       total_count = EXCLUDED.total_count, complete = EXCLUDED.complete,
       our_count = EXCLUDED.our_count, best_rank = EXCLUDED.best_rank,
       top_text = EXCLUDED.top_text, top_user = EXCLUDED.top_user,
       top_likes = EXCLUDED.top_likes`, [scan.url, scan.readCount, scan.totalCount, scan.complete, scan.ourCount,
        scan.bestRank, scan.topText, scan.topUser, scan.topLikes]);
    // Replaced wholesale: a re-scan is the newer truth about what is on the video,
    // and merging would keep comments that have since been deleted.
    await exports.pool.query('DELETE FROM link_product_comment WHERE url = $1', [scan.url]);
    if (scan.hits.length > 0) {
        await exports.pool.query(`INSERT INTO link_product_comment (url, product, rank, likes, username, text, posted_at)
       SELECT $1, p, r, l, u, t, d::timestamptz
         FROM unnest($2::text[], $3::int[], $4::int[], $5::text[], $6::text[], $7::text[])
              AS x(p, r, l, u, t, d)
       ON CONFLICT (url, product, rank) DO UPDATE SET
         likes = EXCLUDED.likes, username = EXCLUDED.username, text = EXCLUDED.text,
         -- COALESCE, so a read that came back without a date does not erase one
         -- an earlier read captured. The date is a fact about the comment; our
         -- failure to see it this time is a fact about the request.
         posted_at = COALESCE(EXCLUDED.posted_at, link_product_comment.posted_at)`, [scan.url, scan.hits.map((h) => h.product), scan.hits.map((h) => h.rank),
            scan.hits.map((h) => h.likes), scan.hits.map((h) => h.username),
            scan.hits.map((h) => h.text.slice(0, 300)),
            scan.hits.map((h) => h.postedAt ?? null)]);
    }
}
/**
 * Our product comments, grouped by what they SAY, most-carried first.
 *
 * NOTHING NEW IS RECORDED FOR THIS. Every press of "Extract comments" already
 * writes each of our comments it finds to link_product_comment — the product, the
 * position, the likes, the account and the text — so this counts rows that are
 * already there. A tally that is derived cannot disagree with the links it came
 * from, and it is right the moment a scan finishes.
 *
 * GROUPED CASE- AND SPACE-BLIND: "Purifytext has zero competition" and
 * "purifytext has zero competition" are one comment posted twice. The spelling
 * shown is the first recorded.
 *
 * WHY FREQUENCY IS THE INTERESTING COLUMN. One comment on a hundred links is a
 * line somebody can search for and find our whole operation with — measured on
 * the real table, the top one sits on 103 links. Forty comments on forty links is
 * the bank being used as intended. The count is what tells those apart, and it is
 * invisible on any per-link view.
 *
 * AND WHAT IT COST. Every comment handed to a worker is recorded on the click
 * that served it (clicked_link.served_comment), so the same grouping gives the
 * other half of the story: served 633 times, found on 15 links, 2%. That ratio is
 * the yield of a comment, and it is the number nothing else in the dashboard
 * shows — measured across the whole table, 82,181 comments have been served and
 * 20,047 of ours are on links, and the per-comment spread runs from 0% to 14%.
 *
 * A comment found but never served was not posted by a worker: 2,410 of the
 * distinct texts are in that group, which is the liker's own work. Their ratio is
 * null rather than zero — dividing by nothing is not a failure.
 *
 * `urls` narrows it to a set of links (the page's current filter). Empty or
 * omitted means every scanned link. BOTH HALVES ARE SCOPED THE SAME WAY, or a
 * cluster-scoped found count against a pool-wide served count would read as a
 * collapse in yield that is really just a smaller numerator.
 *
 * `days` narrows it in TIME, and the same rule applies to both halves: served
 * counts only clicks inside the window, found counts only links whose last scan
 * falls inside it.
 *
 * WHAT "FOUND IN THE LAST 30 DAYS" MEANS. The comment's own posting date, from
 * TikTok's create_time, which the scan now stores. Rows written before that
 * existed have no posted_at, and those fall back to the date their link was last
 * scanned — the best available answer, and the only one there used to be.
 *
 * The served side is filtered on the click that served it, so the two halves are
 * about the same period even though they are measured on different clocks: one is
 * when the comment went up, the other when we handed it out.
 */
async function getProductCommentTally(opts = {}) {
    await ensureClickedTable();
    const urls = (opts.urls ?? []).filter((u) => typeof u === 'string' && u);
    const limit = Math.max(1, Math.min(2000, opts.limit ?? 500));
    // 0 or absent means all time. Clamped so a hand-edited query cannot ask for a
    // window the planner has to think about.
    const days = Math.max(0, Math.min(3650, Math.round(opts.days ?? 0)));
    const since = days > 0 ? `now() - interval '${days} days'` : '';
    const conds = [];
    if (urls.length)
        conds.push('c.url = ANY($1::text[])');
    // ONE PRODUCT, when asked. The rows are per (url, product, rank), so this is a
    // plain filter — and it has to be a filter rather than a post-hoc pick, or a
    // comment naming two products would be counted under both and ranked twice.
    const product = String(opts.product ?? '').trim();
    if (product)
        conds.push(`c.product = ${quoteLiteral(product)}`);
    // ONE GENRE'S PRODUCTS — the admin's master switch. On the comment rows and
    // on the served half alike, so the ratio compares like with like.
    const inProducts = opts.products?.length
        ? `IN (${opts.products.map((p) => quoteLiteral(p)).join(', ')})`
        : '';
    if (inProducts)
        conds.push(`c.product ${inProducts}`);
    const servedProducts = inProducts ? ` AND k.product ${inProducts}` : '';
    // THE COMMENT'S OWN DATE, AND ONLY THAT. This used to fall back to the link's
    // last scan where posted_at was missing, which quietly broke the promise the
    // dropdown makes: a comment posted on 18 August sat in a 7-day window because
    // its link had been scanned yesterday. A date we do not have is not evidence of
    // recency, so an undated row is simply out of a windowed view — and back in it
    // the moment an extract fills its date, which is self-healing.
    if (since)
        conds.push(`c.posted_at >= ${since}`);
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const args = urls.length ? [urls, limit] : [limit];
    const lim = urls.length ? '$2' : '$1';
    // Served counts, grouped the same way and scoped the same way, so the two
    // halves of the ratio are about the same links.
    //
    // TWO OF THEM WHEN A WINDOW IS ON. "Served 0 times" inside a 7-day window is
    // not the same statement as "never handed to anybody", and the page cannot tell
    // them apart from one number. On the real table a 7-day window holds 2,825
    // comments, 2,146 of which have no serving inside it — but 722 of those were
    // served before it, some of them hundreds of times. Calling those "not served"
    // is simply false.
    const servedWhere = (urls.length ? 'AND k.url = ANY($1::text[])' : '') +
        servedProducts +
        (since ? ` AND k.clicked_at >= ${since}` : '');
    const { rows } = await exports.pool.query(`WITH workers AS (
       -- The @handles of our own workers, from their profiles. A comment is
       -- "ours" in this table because its TEXT names a product, which says
       -- nothing about who typed it — and the difference is the whole answer to
       -- "why does this say never served". Measured on the real table: of 19,809
       -- rows, 6,886 were posted by our workers and 12,923 by other accounts
       -- entirely, and 2,370 of the workers' own were text the app never served
       -- them.
       SELECT DISTINCT lower(substring(p.tiktok_url from '@([^/?#]+)')) AS handle
         FROM user_profile p WHERE p.tiktok_url IS NOT NULL
     ), served AS (
       SELECT lower(btrim(k.served_comment)) AS key, count(*) AS n
         FROM clicked_link k
        WHERE k.served_comment IS NOT NULL AND btrim(k.served_comment) <> ''
          ${servedWhere}
        GROUP BY lower(btrim(k.served_comment))
     ), served_ever AS (
       -- The same count with the DATE filter off, so a row can say "served
       -- earlier" instead of "never served".
       SELECT lower(btrim(k.served_comment)) AS key, count(*) AS n,
              max(k.clicked_at) AS last_at
         FROM clicked_link k
        WHERE k.served_comment IS NOT NULL AND btrim(k.served_comment) <> ''
          ${urls.length ? 'AND k.url = ANY($1::text[])' : ''}${servedProducts}
        GROUP BY lower(btrim(k.served_comment))
     )
     SELECT min(c.text) AS text,
            count(DISTINCT c.url) AS links,
            count(*) AS hits,
            array_agg(DISTINCT c.product) AS products,
            min(c.rank) AS best_rank,
            sum(c.likes) AS likes,
            count(DISTINCT lower(c.username)) AS accounts,
            count(DISTINCT lower(c.username)) FILTER (WHERE w.handle IS NOT NULL)
              AS our_accounts,
            count(*) FILTER (WHERE w.handle IS NOT NULL) AS by_workers,
            max(s.scanned_at) AS last_seen,
            max(c.posted_at) AS last_posted,
            coalesce(max(v.n), 0) AS served,
            coalesce(max(e.n), 0) AS served_ever,
            max(e.last_at) AS served_last
       FROM link_product_comment c
       LEFT JOIN link_comment_scan s ON s.url = c.url
       LEFT JOIN served v ON v.key = lower(btrim(c.text))
       LEFT JOIN served_ever e ON e.key = lower(btrim(c.text))
       LEFT JOIN workers w ON w.handle = lower(c.username)
       ${where}
      GROUP BY lower(btrim(c.text))
      ORDER BY count(DISTINCT c.url) DESC, count(*) DESC, min(c.text)
      LIMIT ${lim}`, args);
    // The totals are over the whole set, not the page of rows returned, or a
    // truncated list would report a truncated total.
    const { rows: tot } = await exports.pool.query(`WITH workers AS (
       SELECT DISTINCT lower(substring(p.tiktok_url from '@([^/?#]+)')) AS handle
         FROM user_profile p WHERE p.tiktok_url IS NOT NULL
     )
     SELECT count(DISTINCT lower(btrim(c.text))) AS distinct,
            count(*) AS hits,
            count(DISTINCT c.url) AS links,
            count(*) FILTER (WHERE w.handle IS NOT NULL) AS by_workers
       FROM link_product_comment c
       ${since ? 'LEFT JOIN link_comment_scan s ON s.url = c.url' : ''}
       LEFT JOIN workers w ON w.handle = lower(c.username)
       ${where}`, urls.length ? [urls] : []);
    // How many rows the window had to hold back for want of a date. Reported, not
    // hidden: a count that silently shrinks is a count nobody can trust.
    const { rows: und } = since
        ? await exports.pool.query(`SELECT count(*) AS n FROM link_product_comment c
          WHERE c.posted_at IS NULL
            ${urls.length ? 'AND c.url = ANY($1::text[])' : ''}
            ${inProducts ? `AND c.product ${inProducts}` : ''}`, urls.length ? [urls] : [])
        : { rows: [{ n: '0' }] };
    const { rows: srv } = await exports.pool.query(`SELECT count(*) AS served FROM clicked_link k
      WHERE k.served_comment IS NOT NULL AND btrim(k.served_comment) <> ''
        ${urls.length ? 'AND k.url = ANY($1::text[])' : ''}${servedProducts}
        ${since ? `AND k.clicked_at >= ${since}` : ''}`, urls.length ? [urls] : []);
    return {
        rows: rows.map((r) => {
            const links = Number(r.links);
            const served = Number(r.served ?? 0);
            const servedEver = Number(r.served_ever ?? 0);
            return {
                text: r.text,
                links,
                hits: Number(r.hits),
                products: r.products ?? [],
                bestRank: r.best_rank,
                likes: Number(r.likes ?? 0),
                accounts: Number(r.accounts ?? 0),
                ourAccounts: Number(r.our_accounts ?? 0),
                byWorkers: Number(r.by_workers ?? 0),
                lastSeen: r.last_seen ? r.last_seen.toISOString() : null,
                lastPosted: r.last_posted ? r.last_posted.toISOString() : null,
                served,
                servedEver,
                servedLast: r.served_last ? r.served_last.toISOString() : null,
                // NULL, NOT ZERO, when it was never handed out: the liker posts comments
                // of its own, and "no yield" is a different statement from "never tried".
                ratio: served > 0 ? Math.round((100 * links) / served) : null,
            };
        }),
        distinct: Number(tot[0]?.distinct ?? 0),
        hits: Number(tot[0]?.hits ?? 0),
        links: Number(tot[0]?.links ?? 0),
        served: Number(srv[0]?.served ?? 0),
        byWorkers: Number(tot[0]?.by_workers ?? 0),
        undated: Number(und[0]?.n ?? 0),
    };
}
// ── SOLVING A CAPTCHA FROM A PHONE, ANYWHERE ────────────────────────────────
//
// The liker runs headless on one machine at home. When TikTok puts a rotation
// puzzle in front of an account the run stops dead: the comment list renders as
// grey placeholders, the account stays signed in, and every symptom points at
// the DOM while none of them is the cause. Somebody has to drag a slider, and
// the wait gives up after a few minutes whether anyone noticed or not.
//
// Until now the only answer was to be at that machine. This table is the relay
// that removes that: the worker posts the puzzle here and polls for a verdict,
// and /admin/captcha — this app, already on the internet, already behind the
// admin login — shows it on a phone and sends the answer back.
//
// WHY THROUGH HERE rather than opening the liker's own control panel to the
// internet. That panel can start browsers signed in to real accounts and post
// public comments, and it binds to localhost for exactly that reason. This app
// is already deployed, already HTTPS, and already refuses anyone who is not the
// admin, so the phone needs no tunnel, no port forwarding and no new door into
// the house.
//
// THE PAYLOADS ARE SMALL AND SHORT-LIVED. Two base64 images of a hundred-odd
// pixels square, or one screenshot of the widget; tens of kilobytes, deleted as
// soon as the worker has read the answer, and pruned after an hour regardless.
// Nothing here is history worth keeping — an unanswered puzzle is stale within
// minutes, because the run it was blocking has long since moved on.
let captchaReady = null;
function ensureCaptchaTable() {
    if (!captchaReady) {
        captchaReady = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS captcha_request (
          id          TEXT PRIMARY KEY,
          -- Which account is stuck. Nine can be running at once and the answer
          -- has to go back to the right browser.
          profile     TEXT NOT NULL,
          -- 'rotate' is the disc-and-annulus puzzle, which one number solves.
          -- Anything else needs taps on a picture, so the payload differs.
          kind        TEXT NOT NULL,
          instruction TEXT NOT NULL DEFAULT '',
          -- rotate: the two images TikTok sent, base64, as the widget got them.
          outer_b64   TEXT,
          inner_b64   TEXT,
          -- other kinds: a screenshot of the widget, and its size in CSS pixels
          -- so a tap at a fraction of the picture maps back to a real click.
          shot_b64    TEXT,
          box_w       DOUBLE PRECISION,
          box_h       DOUBLE PRECISION,
          -- {"angle":n} | {"points":[[x,y]…]} | {"refresh":true} | {"give_up":true}
          answer      JSONB,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          answered_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS captcha_request_open
          ON captcha_request (created_at DESC);
      `)
            .then(() => undefined);
    }
    return captchaReady;
}
function captchaRow(r) {
    return {
        id: r.id,
        profile: r.profile,
        kind: r.kind,
        instruction: r.instruction ?? '',
        outer: r.outer_b64,
        inner: r.inner_b64,
        shot: r.shot_b64,
        boxW: r.box_w === null ? null : Number(r.box_w),
        boxH: r.box_h === null ? null : Number(r.box_h),
        answer: r.answer ?? null,
        createdAt: r.created_at.toISOString(),
        answeredAt: r.answered_at ? r.answered_at.toISOString() : null,
    };
}
/**
 * An hour is generous and still finite.
 *
 * Called from the write paths rather than on a schedule: there is no cron here
 * that runs often enough to matter, and the table is only ever touched while a
 * run is actually blocked.
 */
async function pruneCaptchaRequests() {
    await ensureCaptchaTable();
    const { rowCount } = await exports.pool.query(`DELETE FROM captcha_request WHERE created_at < now() - interval '1 hour'`);
    return rowCount ?? 0;
}
/** Put one puzzle up for a person to look at. Returns its id. */
async function createCaptchaRequest(v) {
    await ensureCaptchaTable();
    await pruneCaptchaRequests().catch(() => 0);
    // The id carries the profile and the minute, which makes a stuck row readable
    // in the table without a join, and the random tail keeps two puzzles on one
    // account in one minute apart.
    const id = `${v.profile}-${Date.now().toString(36)}-` +
        Math.random().toString(36).slice(2, 8);
    // ONE OPEN PUZZLE PER ACCOUNT. A profile that met a captcha, timed out and met
    // another would otherwise leave the first on the page, and answering the wrong
    // one sends a drag to a browser that has moved on.
    await exports.pool.query(`DELETE FROM captcha_request WHERE profile = $1 AND answer IS NULL`, [
        v.profile,
    ]);
    await exports.pool.query(`INSERT INTO captcha_request
       (id, profile, kind, instruction, outer_b64, inner_b64, shot_b64, box_w, box_h)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [
        id,
        v.profile,
        v.kind,
        v.instruction ?? '',
        v.outer ?? null,
        v.inner ?? null,
        v.shot ?? null,
        v.boxW ?? null,
        v.boxH ?? null,
    ]);
    return id;
}
/** One puzzle, for the worker polling its own or the page rendering it. */
async function getCaptchaRequest(id) {
    await ensureCaptchaTable();
    const { rows } = await exports.pool.query(`SELECT * FROM captcha_request WHERE id = $1`, [id]);
    return rows[0] ? captchaRow(rows[0]) : null;
}
/**
 * Everything waiting on a person, newest first.
 *
 * Answered rows come too, briefly: the page has to be able to say "sent" rather
 * than have the card vanish the instant Submit is pressed, which reads as the
 * answer having been lost.
 */
async function listCaptchaRequests() {
    await ensureCaptchaTable();
    await pruneCaptchaRequests().catch(() => 0);
    const { rows } = await exports.pool.query(`SELECT * FROM captcha_request
      WHERE created_at > now() - interval '15 minutes'
      ORDER BY created_at DESC LIMIT 12`);
    return rows.map(captchaRow);
}
/** Save what the person decided. False when that puzzle is already gone. */
async function answerCaptchaRequest(id, answer) {
    await ensureCaptchaTable();
    const { rowCount } = await exports.pool.query(`UPDATE captcha_request
        SET answer = $2::jsonb, answered_at = now()
      WHERE id = $1 AND answer IS NULL`, [id, JSON.stringify(answer)]);
    return (rowCount ?? 0) > 0;
}
/**
 * The worker has read the answer and acted on it, so the row is finished.
 *
 * Deleted rather than flagged: the only reader is gone, the images are the
 * biggest thing in the table, and a "done" row on the page is one more thing to
 * scroll past while another account is stuck.
 */
async function closeCaptchaRequest(id) {
    await ensureCaptchaTable();
    await exports.pool.query(`DELETE FROM captcha_request WHERE id = $1`, [id]);
}
/** Which links carry one exact comment, newest scan first. */
/**
 * Links carrying a comment of ours with no posting date, oldest scan first.
 *
 * A row has no date only because it was written before the scan learned to keep
 * one; re-reading the link fills it, since the date comes from TikTok rather than
 * from our clock. So this is not a repair of bad data — it is the same extract,
 * aimed at exactly the links that would benefit.
 *
 * OLDEST SCAN FIRST, because those are also the links whose comment list is most
 * out of date: the pass that fills the dates re-reads the comments as it goes,
 * so the least-recently-checked link gets the most out of it.
 *
 * `urls` scopes it to the page's current filter; empty means everywhere.
 */
/**
 * The best comments this product has, by whichever measure the admin chose.
 *
 * SAME NUMBERS AS THE FREQUENCY MODAL, deliberately: this is that list, filtered
 * to one product and cut to the top N. If serving is going to be driven by a
 * ranking, the ranking has to be the one the admin can see and argue with.
 *
 *   links     how many videos carry it — reach
 *   ratio     how often a serving ends up on the link — yield
 *   balanced  half of each, normalised against the best in the list, because a
 *             count that runs to 200 and a percentage under 30 do not add
 *
 * Cached, because it is two grouped scans and a click cannot wait for them.
 */
async function getTopCommentsForProduct(product, opt) {
    const key = `topComments:${product}:${opt.rank}:${opt.days}:${opt.count}`;
    return (0, poolCache_1.cached)(key, poolCache_1.TTL.scan, async () => {
        const t = await getProductCommentTally({
            product,
            days: opt.days,
            limit: 1000,
        }).catch(() => null);
        // ONE COMMENT, HOWEVER ITS NAME WAS SPELLED. Served under an alias, a
        // comment comes back from the scan as different text (ρυrіfуtеxt, not
        // purifytext) and the tally counts it as a separate comment - so its
        // servings and landings would split between two rows and neither would rank.
        // Merged on the folded text, shown under the plainest spelling.
        const merged = new Map();
        for (const r of t?.rows ?? []) {
            const key = (0, lookalike_1.flatFold)(r.text);
            const plain = (0, lookalike_1.fold)(r.text) === r.text.toLowerCase();
            const m = merged.get(key);
            if (!m)
                merged.set(key, { text: r.text, plain, links: r.links, served: r.served });
            else {
                if (plain && !m.plain) {
                    m.text = r.text;
                    m.plain = true;
                }
                m.links += r.links;
                m.served += r.served;
            }
        }
        const rows = Array.from(merged.values()).map((m) => ({
            text: m.text,
            links: m.links,
            served: m.served,
            ratio: m.served > 0 ? Math.round((100 * m.links) / m.served) : null,
        }));
        // A ratio needs enough servings to mean anything; below that a comment is
        // ranked on reach alone rather than on a coin toss.
        const RATED = 20;
        const rated = rows.filter((r) => r.served >= RATED && r.ratio !== null);
        const maxLinks = Math.max(1, ...rated.map((r) => r.links));
        const maxPct = Math.max(1, ...rated.map((r) => r.ratio ?? 0));
        const pool = opt.rank === 'links'
            ? rows.slice().sort((a, b) => b.links - a.links)
            : rated
                .slice()
                .sort((a, b) => opt.rank === 'ratio'
                ? (b.ratio ?? 0) - (a.ratio ?? 0) || b.links - a.links
                : 0.5 * (b.links / maxLinks) +
                    0.5 * ((b.ratio ?? 0) / maxPct) -
                    (0.5 * (a.links / maxLinks) + 0.5 * ((a.ratio ?? 0) / maxPct)));
        // A ranking with nothing in it must not silently serve nothing: the caller
        // falls back to the written bank, which is what an empty list means.
        const top = pool.slice(0, opt.count);
        const chances = (0, config_1.topServeChances)(top);
        return top.map((r, i) => ({
            text: r.text,
            links: r.links,
            ratio: r.ratio,
            served: r.served,
            // This comment's share of the servings, in percent (see topServeChances).
            chance: Math.round(chances[i] * 10) / 10,
        }));
    });
}
async function getUrlsMissingCommentDates(opts = {}) {
    await ensureClickedTable();
    const urls = (opts.urls ?? []).filter((u) => typeof u === 'string' && u);
    const limit = Math.max(1, Math.min(500, opts.limit ?? 60));
    const { rows } = await exports.pool.query(`SELECT c.url
       FROM link_product_comment c
       LEFT JOIN link_comment_scan s ON s.url = c.url
      WHERE c.posted_at IS NULL
        ${urls.length ? 'AND c.url = ANY($1::text[])' : ''}
      GROUP BY c.url, s.scanned_at
      ORDER BY s.scanned_at NULLS FIRST
      LIMIT ${urls.length ? '$2' : '$1'}`, urls.length ? [urls, limit] : [limit]);
    return rows.map((r) => r.url);
}
/** How many comment rows still have no posting date, and on how many links. */
async function countMissingCommentDates(urls = []) {
    await ensureClickedTable();
    const scoped = urls.filter((u) => typeof u === 'string' && u);
    const { rows } = await exports.pool.query(`SELECT count(*) AS n, count(DISTINCT url) AS links
       FROM link_product_comment
      WHERE posted_at IS NULL
        ${scoped.length ? 'AND url = ANY($1::text[])' : ''}`, scoped.length ? [scoped] : []);
    return { rows: Number(rows[0]?.n ?? 0), links: Number(rows[0]?.links ?? 0) };
}
async function getLinksForComment(text, limit = 200, days = 0, 
/** Only rows of these products (the admin's genre); all when omitted. */
products) {
    await ensureClickedTable();
    // THE SAME WINDOW AS THE LIST IT OPENS FROM. It used to ignore the window
    // entirely, so a row that qualified on one recent link expanded into every link
    // that ever carried the text — which is how a comment dated 18 August appeared
    // under "last 7 days". The rows are the evidence for the count above them; they
    // have to be the same rows.
    const n = Math.max(0, Math.min(3650, Math.round(days)));
    const since = n > 0 ? `AND c.posted_at >= now() - interval '${n} days'` : '';
    const { rows } = await exports.pool.query(`SELECT c.url, c.product, c.rank, c.likes, c.username, c.posted_at
       FROM link_product_comment c
      WHERE lower(btrim(c.text)) = lower(btrim($1))
        ${since}
        ${products?.length ? `AND c.product IN (${products.map((p) => quoteLiteral(p)).join(', ')})` : ''}
      ORDER BY c.posted_at DESC NULLS LAST, c.rank, c.url
      LIMIT $2`, [text, Math.max(1, Math.min(500, limit))]);
    return rows.map((r) => ({
        url: r.url,
        product: r.product,
        rank: r.rank,
        likes: r.likes,
        username: r.username,
        postedAt: r.posted_at ? r.posted_at.toISOString() : null,
    }));
}
/** Scan rows for a set of URLs, with the products present on each. */
async function getLinkScans(urls) {
    if (urls.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT s.url, s.scanned_at, s.read_count, s.total_count, s.complete,
            s.our_count, s.best_rank, s.top_text, s.top_user, s.top_likes,
            array_agg(DISTINCT c.product) FILTER (WHERE c.product IS NOT NULL) AS products
       FROM link_comment_scan s
       LEFT JOIN link_product_comment c ON c.url = s.url
      WHERE s.url = ANY($1::text[])
      GROUP BY s.url, s.scanned_at, s.read_count, s.total_count, s.complete,
               s.our_count, s.best_rank, s.top_text, s.top_user, s.top_likes`, [urls]);
    const out = {};
    for (const r of rows) {
        out[r.url] = {
            url: r.url,
            scannedAt: r.scanned_at.toISOString(),
            readCount: r.read_count,
            totalCount: r.total_count,
            complete: r.complete,
            ourCount: r.our_count,
            bestRank: r.best_rank,
            topText: r.top_text,
            topUser: r.top_user,
            topLikes: r.top_likes,
            products: r.products ?? [],
        };
    }
    return out;
}
/**
 * Scanned links whose top comment has neither a reply draft nor a skip verdict.
 *
 * Both exclusions matter: a link with a draft is done, and a link already judged
 * unrelated must not be re-judged — that is the difference between one pass over
 * the backlog and paying for the same verdicts on every run.
 */
async function getLinksNeedingReplies(limit) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT s.url, s.top_text, s.top_user
       FROM link_comment_scan s
      WHERE COALESCE(s.top_text, '') <> ''
        AND NOT EXISTS (SELECT 1 FROM comment_reply_draft d WHERE d.url = s.url)
        AND NOT EXISTS (SELECT 1 FROM comment_reply_skip k WHERE k.url = s.url)
      ORDER BY s.top_likes DESC NULLS LAST
      LIMIT $1`, [Math.max(1, Math.min(500, limit))]);
    return rows.map((r) => ({ url: r.url, topText: r.top_text, topUser: r.top_user }));
}
/** Record top comments that are not about humanizers or AI detection. */
async function saveReplySkips(rows) {
    if (rows.length === 0)
        return 0;
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO comment_reply_skip (url, top_text)
     SELECT u, t FROM unnest($1::text[], $2::text[]) AS x(u, t)
     ON CONFLICT (url) DO NOTHING`, [rows.map((r) => r.url), rows.map((r) => r.topText.slice(0, 500))]);
    return rowCount ?? 0;
}
async function countReplySkips() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT count(*)::text AS n FROM comment_reply_skip');
    return Number(rows[0]?.n ?? 0);
}
/** Forget every skip verdict, so unrelated comments are judged again. */
async function clearReplySkips() {
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query('DELETE FROM comment_reply_skip');
    return rowCount ?? 0;
}
async function saveReplyDrafts(drafts) {
    if (drafts.length === 0)
        return 0;
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO comment_reply_draft (url, top_text, top_user, product, reply)
     SELECT u, t, tu, p, r
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
            AS x(u, t, tu, p, r)`, [drafts.map((d) => d.url), drafts.map((d) => d.topText.slice(0, 500)),
        drafts.map((d) => d.topUser ?? ''), drafts.map((d) => d.product),
        drafts.map((d) => d.reply.slice(0, 500))]);
    return rowCount ?? 0;
}
async function getReplyDrafts(opts) {
    await ensureClickedTable();
    const q = (opts.q ?? '').trim();
    const params = q ? [`%${q}%`] : [];
    const conds = q ? [`(d.top_text ILIKE $1 OR d.reply ILIKE $1 OR d.url ILIKE $1)`] : [];
    if (opts.products?.length) {
        params.push(opts.products);
        conds.push(`d.product = ANY($${params.length}::text[])`);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const { rows: cnt } = await exports.pool.query(`SELECT count(*)::text AS n FROM comment_reply_draft d ${where}`, params);
    const { rows } = await exports.pool.query(`SELECT d.id, d.url, d.top_text, d.top_user, d.product, d.reply, d.created_at, d.used,
            s.total_count, s.read_count
       FROM comment_reply_draft d
       LEFT JOIN link_comment_scan s ON s.url = d.url
       ${where}
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, Math.max(1, Math.min(200, opts.limit)), Math.max(0, opts.offset)]);
    return {
        matched: Number(cnt[0]?.n ?? 0),
        rows: rows.map((r) => ({
            id: Number(r.id),
            url: r.url,
            topText: r.top_text,
            topUser: r.top_user,
            product: r.product,
            reply: r.reply,
            createdAt: r.created_at.toISOString(),
            used: r.used,
            commentTotal: r.total_count,
            commentRead: r.read_count,
        })),
    };
}
async function setReplyUsed(id, used) {
    await ensureClickedTable();
    await exports.pool.query('UPDATE comment_reply_draft SET used = $2 WHERE id = $1', [id, used]);
}
/**
 * SQL predicate excluding blocked users from a presence scan.
 *
 * blocked_user is keyed by EMAIL (and by bank / TikTok fingerprints), not by
 * user_id — a block has to survive someone signing up again — so the join goes
 * through the auth user's email. Scoring a blocked account would burn minutes of
 * TikTok reads on someone who cannot work anyway, and put a badge on a row the
 * admin has already dealt with.
 *
 * user_id is checked too: a block recorded before the email was known still
 * counts.
 */
const NOT_BLOCKED = `
  NOT EXISTS (
    SELECT 1 FROM blocked_user b
     WHERE (b.email IS NOT NULL AND b.email = lower(au.email))
        OR (b.user_id IS NOT NULL AND b.user_id = c.user_id)
  )`;
/**
 * Links a user opened on one day (UTC) whose comments can be read — TikTok, plus
 * YouTube and Reddit when their keys are set (lib/platformComments) — newest first.
 */
/**
 * NOT A LINK THE ADMIN TOLD THEM TO DELETE THEIR COMMENT FROM (lib/commentRemoval).
 * Those comments are gone because we asked, so the comment check must not count
 * them as missing — no pause, no block, and the worker is told their pay is not
 * reduced. `userParam` is the SQL placeholder holding the user id ($1).
 * (comment_removal is created by lib/commentRemoval; it exists in the database.)
 */
function notRemovalSql(col, userParam = '$1') {
    return `NOT EXISTS (SELECT 1 FROM comment_removal x
            WHERE x.user_id = ${userParam} AND x.url = ${col})`;
}
async function getClickedOnDay(userId, day) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url FROM clicked_link
      WHERE user_id = $1 AND clicked_at::date = $2::date AND ${(0, platformComments_1.verifiableUrlSql)('url')}
        AND ${notRemovalSql('url')}
      -- url breaks ties so the order is identical on every call. The day cap
      -- picks links by position, and a wobbling order would pick a different
      -- hundred each pass and defeat the resume ledger.
      ORDER BY clicked_at DESC, url`, [userId, day]);
    return rows.map((r) => r.url);
}
/** Users who opened at least one TikTok link on `day`, with their profile handle. */
async function getClickersOnDay(day) {
    await Promise.all([ensureClickedTable(), ensureUserProfileTable(), ensureBlockedUserTable()]);
    const { rows } = await exports.pool.query(`SELECT c.user_id, p.tiktok_url, count(*)::text AS n
       FROM clicked_link c
       JOIN user_profile p ON p.user_id = c.user_id
       JOIN "user" au ON au.id = c.user_id
      WHERE c.clicked_at::date = $1::date
        AND ${(0, platformComments_1.verifiableUrlSql)('c.url')}
        AND p.tiktok_url IS NOT NULL AND p.tiktok_url <> ''
        AND ${NOT_BLOCKED}
      GROUP BY c.user_id, p.tiktok_url
      ORDER BY count(*) DESC`, [day]);
    return rows.map((r) => ({ userId: r.user_id, tiktokUrl: r.tiktok_url, clicks: Number(r.n) }));
}
/**
 * Users active in the last `days` days, with the most recent day they clicked.
 *
 * The admin sweep scores each user against their LAST active day rather than
 * today: someone who worked on Monday and not since should still be scored on
 * Monday's links, not on an empty today.
 */
async function getRecentClickers(days) {
    await Promise.all([ensureClickedTable(), ensureUserProfileTable(), ensureBlockedUserTable()]);
    const { rows } = await exports.pool.query(`SELECT c.user_id, p.tiktok_url, max(c.clicked_at)::date AS last_day, count(*)::text AS n
       FROM clicked_link c
       JOIN user_profile p ON p.user_id = c.user_id
       JOIN "user" au ON au.id = c.user_id
      WHERE c.clicked_at >= now() - ($1::int || ' days')::interval
        AND ${(0, platformComments_1.verifiableUrlSql)('c.url')}
        AND p.tiktok_url IS NOT NULL AND p.tiktok_url <> ''
        AND ${NOT_BLOCKED}
      GROUP BY c.user_id, p.tiktok_url
      ORDER BY max(c.clicked_at) DESC`, [days]);
    return rows.map((r) => ({
        userId: r.user_id,
        tiktokUrl: r.tiktok_url,
        lastDay: r.last_day.toISOString().slice(0, 10),
        clicks: Number(r.n),
    }));
}
/** Open a cycle. Returns its id, which the stages fold their totals into. */
async function startPipelineCycle() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('INSERT INTO pipeline_cycle DEFAULT VALUES RETURNING id');
    return Number(rows[0].id);
}
/**
 * Record what one stage did.
 *
 * Merged rather than replaced: a stage can take many ticks, and the last tick's
 * numbers alone would report a slice as though it were the whole stage. Counts
 * accumulate; everything else takes the newest value.
 */
async function recordPipelineStage(cycleId, stage, summary, addCounts = []) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT stages FROM pipeline_cycle WHERE id = $1', [cycleId]);
    const stages = rows[0]?.stages ?? {};
    const prev = stages[stage] ?? {};
    const next = { ...prev, ...summary };
    for (const k of addCounts) {
        const a = Number(prev[k]);
        const b = Number(summary[k]);
        if (Number.isFinite(b))
            next[k] = (Number.isFinite(a) ? a : 0) + b;
    }
    next.ticks = (Number(prev.ticks) || 0) + 1;
    stages[stage] = next;
    await exports.pool.query('UPDATE pipeline_cycle SET stages = $2::jsonb WHERE id = $1', [
        cycleId,
        JSON.stringify(stages),
    ]);
}
/** Close a cycle. */
async function finishPipelineCycle(cycleId) {
    await ensureClickedTable();
    await exports.pool.query('UPDATE pipeline_cycle SET finished_at = now() WHERE id = $1', [cycleId]);
}
/** Record what the extract stage saw on these links this cycle. */
async function savePipelineScans(cycleId, rows) {
    if (rows.length === 0)
        return;
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO pipeline_scan (cycle_id, url, our_count, read_count, rank_cluster, date_cluster)
     SELECT $1, u, o, r, rc, dc
       FROM unnest($2::text[], $3::int[], $4::int[], $5::int[], $6::int[]) AS x(u, o, r, rc, dc)
     ON CONFLICT (cycle_id, url) DO UPDATE SET
       our_count = EXCLUDED.our_count, read_count = EXCLUDED.read_count,
       rank_cluster = EXCLUDED.rank_cluster, date_cluster = EXCLUDED.date_cluster`, [
        cycleId,
        rows.map((r) => r.url),
        rows.map((r) => r.ourCount),
        rows.map((r) => r.readCount),
        rows.map((r) => r.rankCluster),
        rows.map((r) => r.dateCluster),
    ]);
}
/**
 * Compare two cycles link by link.
 *
 * Only links BOTH cycles read can be compared: a link the later cycle did not
 * reach says nothing about whether it gained a comment, and counting it as "not
 * gained" would report the scan's own coverage as a failure to place comments.
 *
 * The two dimensions are reported differently on purpose. There are thirty
 * search-rank clusters and they are ONE population as far as this question goes,
 * so they come back as a single row. The posted-date side covers only the top
 * three and those are worth seeing apart, so they come back one row each.
 *
 * A link can sit in a rank cluster and a date cluster at once, so the two
 * results overlap rather than summing.
 */
async function getCycleCoverage(earlierId, laterId, by) {
    await ensureClickedTable();
    const col = by === 'rank' ? 'rank_cluster' : 'date_cluster';
    const perCluster = by === 'date';
    const { rows } = await exports.pool.query(`SELECT ${perCluster ? `cur.${col}` : 'NULL::int'} AS cluster,
            COUNT(*) FILTER (WHERE prev.url IS NOT NULL)::int                        AS compared,
            COUNT(*) FILTER (WHERE prev.our_count = 0)::int                          AS lacked,
            COUNT(*) FILTER (WHERE prev.our_count = 0 AND cur.our_count > 0)::int    AS gained,
            COUNT(*)::int                                                            AS read,
            COUNT(*) FILTER (WHERE cur.our_count > 0)::int                           AS with_ours
       FROM pipeline_scan cur
       LEFT JOIN pipeline_scan prev ON prev.url = cur.url AND prev.cycle_id = $1
      WHERE cur.cycle_id = $2 AND cur.${col} IS NOT NULL
      ${perCluster ? `GROUP BY cur.${col} ORDER BY cur.${col}` : ''}`, [earlierId, laterId]);
    return rows
        // The ungrouped form still returns a row when nothing matched; drop it, or
        // the report shows a table of zeroes rather than saying there is nothing.
        .filter((r) => r.read > 0)
        .map((r) => ({
        cluster: perCluster ? `date cluster ${r.cluster}` : 'all search-rank clusters',
        compared: r.compared,
        lacked: r.lacked,
        gained: r.gained,
        read: r.read,
        withOurs: r.with_ours,
    }));
}
/** Keep the table from growing without bound: drop scans for old cycles. */
async function prunePipelineScans(keepCycles = 8) {
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query(`DELETE FROM pipeline_scan
      WHERE cycle_id NOT IN (
        SELECT id FROM pipeline_cycle ORDER BY started_at DESC LIMIT $1
      )`, [Math.max(2, keepCycles)]);
    return rowCount ?? 0;
}
/** Cycles newest first, for the report. */
async function getPipelineCycles(limit = 60) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT id, started_at, finished_at, stages
       FROM pipeline_cycle ORDER BY started_at DESC LIMIT $1`, [Math.max(1, Math.min(500, limit))]);
    return rows.map((r) => ({
        id: Number(r.id),
        startedAt: r.started_at.toISOString(),
        finishedAt: r.finished_at ? r.finished_at.toISOString() : null,
        stages: r.stages ?? {},
    }));
}
/** One named value, or null when it has never been set. */
async function getAppState(key) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT value FROM app_kv WHERE key = $1', [key]);
    return rows[0]?.value ?? null;
}
// ── Which LLM every generation uses ──────────────────────────────────────────
// One setting for the whole app: comments, replies, title classification and
// audience analysis all run through llmChat, so choosing here changes all of
// them. Stored rather than compiled in so it can be switched without a deploy —
// which is the point when one model starts refusing or drifting.
/** The chosen model, or the default when nothing has been chosen. */
async function getLlmModel() {
    const v = await getAppState('llm_model').catch(() => null);
    return (0, config_1.isLlmModel)(v) ? v : config_1.DEFAULT_LLM_MODEL;
}
/** Choose the model. Anything not on the list is refused rather than stored. */
async function setLlmModel(model) {
    if (!(0, config_1.isLlmModel)(model))
        throw new Error(`Unknown model: ${model}`);
    await setAppState('llm_model', model);
    return model;
}
/** Set one named value. */
async function setAppState(key, value) {
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO app_kv (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);
}
// ── How the two clusterings are mixed ────────────────────────────────────────
// A percentage, set on the admin Links page: how often a served link is drawn
// from the posted-date ordering rather than the search-rank one. Replaces the
// old five-minute rank/date schedule, which made the ratio depend on the clock.
const CLUSTER_DATE_SHARE_KEY = 'cluster_date_share';
async function getClusterDateShare() {
    const raw = await getAppState(CLUSTER_DATE_SHARE_KEY).catch(() => null);
    return (0, clusterMix_1.clampShare)(raw);
}
const CLUSTER_PHOTO_PENALTY_KEY = 'cluster_photo_rank_penalty';
/** The factor photos' search ranks are multiplied by (1 = none). See lib/clusterMix. */
async function getPhotoRankPenalty() {
    const raw = await getAppState(CLUSTER_PHOTO_PENALTY_KEY).catch(() => null);
    return (0, clusterMix_1.clampPhotoPenalty)(raw);
}
async function setPhotoRankPenalty(v) {
    const n = (0, clusterMix_1.clampPhotoPenalty)(v);
    await setAppState(CLUSTER_PHOTO_PENALTY_KEY, String(n));
    (0, poolCache_1.invalidate)('adminLinks:');
    return n;
}
async function setClusterDateShare(pct) {
    const v = (0, clusterMix_1.clampShare)(pct);
    await setAppState(CLUSTER_DATE_SHARE_KEY, String(v));
    return v;
}
// ── How much of a worker's list each product genre gets ────────────────
//
// Three numbers, one per genre, stored as three keys rather than one JSON blob
// so a half-written save cannot lose the others.
//
// Read by BOTH feeds — the web dashboard and the app — so a change here changes
// what every worker is shown next, which is the whole point of it being a
// setting and not a constant.
const GENRE_MIX_KEY = (genre) => `genre_mix_${genre}`;
async function getGenreMix() {
    const entries = await Promise.all(config_1.GENRES.map(async (g) => [g, (0, config_1.clampGenreShare)(await getAppState(GENRE_MIX_KEY(g)).catch(() => null))]));
    const stored = Object.fromEntries(entries);
    // Nothing set at all is the default, not three zeros: genreWeights would fall
    // back anyway, and returning the default here means the admin form shows what
    // is actually in force.
    const total = config_1.GENRES.reduce((a, g) => a + stored[g], 0);
    return total > 0 ? stored : { ...config_1.DEFAULT_GENRE_MIX };
}
/** Save the shares, clamped, and return what was stored. */
async function saveGenreMix(v) {
    const current = await getGenreMix();
    const next = { ...current };
    for (const g of config_1.GENRES) {
        if (v[g] !== undefined)
            next[g] = (0, config_1.clampGenreShare)(v[g]);
    }
    await Promise.all(config_1.GENRES.map((g) => setAppState(GENRE_MIX_KEY(g), String(next[g]))));
    return next;
}
// ── Serve only links that carry none of our comments ────────────────────────
// Off by default. On, the app and the web dashboard withhold every link already
// known to carry one of our product comments, so a session is spent on videos
// nobody has commented on yet.
//
// "Known to carry one" is the only thing that can be excluded. A link nobody has
// extracted might have ten of ours on it or none — that is what UNEXTRACTED
// means — and withholding those too would cut the pool from ~148k to the 13k
// that have actually been read, which is not what "no product comments" is
// asking for.
const SERVE_ONLY_CLEAN_KEY = "serve_only_clean";
async function getServeOnlyClean() {
    const raw = await getAppState(SERVE_ONLY_CLEAN_KEY).catch(() => null);
    return raw === "1";
}
async function setServeOnlyClean(on) {
    await setAppState(SERVE_ONLY_CLEAN_KEY, on ? "1" : "0");
    return on;
}
/**
 * Every URL an extraction has found one of our comments on.
 *
 * Just the URLs — the serving paths only need to know WHETHER, and the full
 * per-product counts are a much larger read for a set membership test.
 */
/**
 * The genre of each of this worker's recent clicks, per platform, newest first:
 * where they are in the genre blocks (see interleaveByWeight). A click with no
 * product has no genre and reads as '' — it ends a run rather than extending
 * one.
 */
async function getRecentClickGenres(userId, limit = 100) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT platform, product FROM clicked_link
      WHERE user_id = $1 AND clicked_at > now() - interval '2 days'
      ORDER BY clicked_at DESC LIMIT $2`, [userId, Math.max(1, Math.min(500, limit))]);
    const out = {};
    for (const r of rows) {
        const p = r.platform ?? '';
        (out[p] ?? (out[p] = [])).push(r.product ? (0, config_1.genreOfProduct)(r.product) : '');
    }
    return out;
}
/** The ratio retirement setting (see OUR_RATIO_RETIRE_DEFAULT); 0 = off. */
async function getOurRatioRetirePct() {
    const raw = await getAppState('our_ratio_retire_pct').catch(() => null);
    return raw === null || raw === undefined ? config_1.OUR_RATIO_RETIRE_DEFAULT : (0, config_1.clampOurRatioPct)(raw);
}
async function setOurRatioRetirePct(v, genre) {
    const pct = (0, config_1.clampOurRatioPct)(v);
    await setAppState(genre ? `our_ratio_retire_pct:${genre}` : 'our_ratio_retire_pct', String(pct));
    (0, poolCache_1.invalidate)('ourRatioRetired:');
    return pct;
}
/**
 * The ratio rule as each genre sees it. A genre that has saved its own percentage and/or
 * minimum uses them (the one it has not saved follows the shared value); every other genre
 * uses the shared rule. `own` says which of the two a genre has saved.
 */
function getOurRatioRules() {
    return (0, poolCache_1.cached)('ourRatioRetired:rules', poolCache_1.TTL.scan, async () => {
        const shared = { pct: await getOurRatioRetirePct().catch(() => 0), min: await getOurRatioMinComments().catch(() => 0) };
        const byGenre = {};
        const own = {};
        for (const g of config_1.GENRES) {
            const [p, m] = await Promise.all([
                getAppState(`our_ratio_retire_pct:${g}`).catch(() => null),
                getAppState(`our_ratio_retire_min_comments:${g}`).catch(() => null),
            ]);
            if (p == null && m == null)
                continue;
            const mn = Math.round(Number(m));
            byGenre[g] = {
                pct: p == null ? shared.pct : (0, config_1.clampOurRatioPct)(p),
                min: m == null ? shared.min : Number.isFinite(mn) && mn > 0 ? mn : 0,
            };
            own[g] = { pct: p != null, min: m != null };
        }
        return { shared, byGenre, own };
    });
}
/** The rule one genre is held to, and which parts are its own. */
async function getOurRatioRuleFor(genre) {
    const { shared, byGenre, own } = await getOurRatioRules();
    return { ...(byGenre[genre] ?? shared), own: own[genre] ?? { pct: false, min: false } };
}
/** Drop a genre's own ratio rule so it follows the shared one again. */
async function resetOurRatioRule(genre) {
    await exports.pool.query('DELETE FROM app_kv WHERE key = ANY($1::text[])', [
        [`our_ratio_retire_pct:${genre}`, `our_ratio_retire_min_comments:${genre}`],
    ]);
    (0, poolCache_1.invalidate)('ourRatioRetired:');
}
/**
 * The second half of the ratio rule, joined by AND: at least this many of OUR
 * products' comments must have been found on the video before the share can
 * retire it. 0 = no minimum. Without one, a video with 3 comments, 2 of them
 * ours, retires at 67% — two comments of ours retire a small section.
 */
async function getOurRatioMinComments() {
    const n = Math.round(Number(await getAppState('our_ratio_retire_min_comments').catch(() => null)));
    return Number.isFinite(n) && n > 0 ? n : 0;
}
async function setOurRatioMinComments(v, genre) {
    const raw = Math.round(Number(v));
    const n = Number.isFinite(raw) ? Math.min(1000000, Math.max(0, raw)) : 0;
    await setAppState(genre ? `our_ratio_retire_min_comments:${genre}` : 'our_ratio_retire_min_comments', String(n));
    (0, poolCache_1.invalidate)('ourRatioRetired:');
    return n;
}
/**
 * Links whose scanned comments are at least `pct`% ours AND that carry at least
 * the minimum of our comments (getOurRatioMinComments). The share's denominator
 * is the count TikTok reports, or the comments read when that is larger (it
 * reported none, or a stale number).
 */
/**
 * COMMENTS SERVED BUT NOT YET READ BACK. A scan only sees a comment after the
 * served-link check reads the link again (>= SERVED_LAG minutes after the click),
 * so for a while a link looks emptier than it is. Each click that was handed one
 * of our comments since the link's last scan (counting the scan as covering only
 * clicks older than 10 minutes) is assumed to be up: +1 ours, +1 total. Capped at
 * 2 hours; the next read replaces the estimate with the real numbers.
 */
const PENDING_SERVED_SQL = `(
  SELECT c.url, COUNT(*)::int AS n
    FROM clicked_link c
    JOIN link_comment_scan x ON x.url = c.url
   WHERE c.served_comment IS NOT NULL
     AND c.clicked_at > now() - interval '2 hours'
     AND c.clicked_at > x.scanned_at - interval '10 minutes'
   GROUP BY c.url
) p`;
async function getOurRatioRetiredUrls(pct, minComments) {
    if (!(pct > 0))
        return [];
    const min = minComments ?? (await getOurRatioMinComments().catch(() => 0));
    return (0, poolCache_1.cached)(`ourRatioRetired:${pct}:${min}`, poolCache_1.TTL.scan, async () => {
        await ensureClickedTable();
        const { rows } = await exports.pool.query(`SELECT s.url FROM link_comment_scan s
         LEFT JOIN ${PENDING_SERVED_SQL} ON p.url = s.url
        WHERE s.our_count + COALESCE(p.n, 0) > 0
          AND (s.our_count + COALESCE(p.n, 0)) * 100.0
              >= $1 * (GREATEST(COALESCE(s.total_count, 0), s.read_count, s.our_count, 1) + COALESCE(p.n, 0))
          AND s.our_count + COALESCE(p.n, 0) >= $2`, [pct, min]);
        return rows.map((r) => r.url);
    });
}
/**
 * The pool's TikTok links retired by the ratio rule, for the feeds to add to
 * the click-quota retirements. Only TikTok: the scan reads TikTok comments.
 */
/** The URLs the ratio rule retires (any platform; null = the rule is off). */
async function ratioRetiredHits() {
    const { shared, byGenre } = await getOurRatioRules();
    // One set per distinct (percentage, minimum): a genre on the shared rule shares its set.
    const sets = new Map();
    const keyOf = (r) => `${r.pct}:${r.min}`;
    for (const r of [shared, ...Object.values(byGenre)]) {
        if (r.pct > 0 && !sets.has(keyOf(r))) {
            sets.set(keyOf(r), new Set(await getOurRatioRetiredUrls(r.pct, r.min).catch(() => [])));
        }
    }
    if (sets.size === 0)
        return null;
    return {
        has(url, genre) {
            const r = byGenre[genre] ?? shared;
            return r.pct > 0 && (sets.get(keyOf(r))?.has(url) ?? false);
        },
    };
}
async function ourRatioRetiredSet(videos) {
    const hits = await ratioRetiredHits();
    if (!hits)
        return new Set();
    const out = new Set();
    for (const v of videos) {
        const url = String(v.url ?? '');
        if (url && String(v.platform ?? '') === 'tiktok' && hits.has(url, (0, config_1.genreOfRow)(v)))
            out.add(url);
    }
    return out;
}
exports.DEFAULT_REVIVE_RULE = {
    enabled: false,
    product: 'cohumanizer',
    minUsers: 5,
    requireScanned: true,
    reserved: true,
};
const REVIVE_KEY = 'revive_product_rule';
function clampReviveRule(v) {
    const o = (v && typeof v === 'object' ? v : {});
    const int = (x, d, lo, hi) => {
        const n = Math.round(Number(x));
        return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
    };
    const d = exports.DEFAULT_REVIVE_RULE;
    return {
        enabled: o.enabled === undefined ? d.enabled : o.enabled === true,
        product: typeof o.product === 'string' && o.product.trim() ? o.product.trim().toLowerCase() : d.product,
        minUsers: int(o.minUsers, d.minUsers, 0, 1000),
        requireScanned: o.requireScanned === undefined ? d.requireScanned : o.requireScanned === true,
        reserved: o.reserved === undefined ? d.reserved : o.reserved === true,
    };
}
function getReviveRule() {
    return (0, poolCache_1.cached)('revive:rule', poolCache_1.TTL.blocked, async () => {
        const raw = await getAppState(REVIVE_KEY).catch(() => null);
        if (!raw)
            return { ...exports.DEFAULT_REVIVE_RULE };
        try {
            return clampReviveRule(JSON.parse(raw));
        }
        catch {
            return { ...exports.DEFAULT_REVIVE_RULE };
        }
    });
}
async function setReviveRule(v, genre) {
    const rule = clampReviveRule(v);
    if (rule.enabled && !(0, config_1.isProduct)(rule.product))
        throw new Error(`"${rule.product}" is not a product.`);
    // A genre's rule brings back links of THAT genre, so its product has to be one of its own.
    if (genre && rule.enabled && (0, config_1.genreOfProduct)(rule.product) !== genre) {
        throw new Error(`"${rule.product}" is not a product of this genre.`);
    }
    await setAppState(genre ? `${REVIVE_KEY}:${genre}` : REVIVE_KEY, JSON.stringify(rule));
    (0, poolCache_1.invalidate)('revive:');
    return rule;
}
/**
 * The revive rule ONE genre is under. Its own where it saved one; else the shared rule when
 * that rule's product belongs to this genre (that is how it worked before genres had their
 * own); else off, with a product of this genre picked so the form is ready to switch on.
 */
async function getReviveRuleFor(genre) {
    const raw = await getAppState(`${REVIVE_KEY}:${genre}`).catch(() => null);
    if (raw) {
        try {
            return { rule: clampReviveRule(JSON.parse(raw)), own: true };
        }
        catch {
            /* fall through to the shared rule */
        }
    }
    const shared = await getReviveRule();
    if ((0, config_1.genreOfProduct)(shared.product) === genre)
        return { rule: shared, own: false };
    return { rule: { ...exports.DEFAULT_REVIVE_RULE, product: (0, config_1.productsInGenre)(genre)[0] ?? shared.product }, own: false };
}
/** Drop a genre's own revive rule so it follows the shared one again. */
async function resetReviveRule(genre) {
    await exports.pool.query('DELETE FROM app_kv WHERE key = $1', [`${REVIVE_KEY}:${genre}`]);
    (0, poolCache_1.invalidate)('revive:');
}
/** Every revive rule in force: one per genre, each applying to its own product's links. */
function getReviveRules() {
    return (0, poolCache_1.cached)('revive:rules', poolCache_1.TTL.blocked, async () => {
        const out = [];
        for (const g of config_1.GENRES) {
            const { rule } = await getReviveRuleFor(g);
            // A genre's rule is only meaningful when its product belongs to it.
            if (rule.enabled && (0, config_1.isProduct)(rule.product) && (0, config_1.genreOfProduct)(rule.product) === g)
                out.push(rule);
        }
        return out;
    });
}
/**
 * Every link the rule covers right now, whatever its platform or genre (those
 * are checked against the pool in reviveSet). About two seconds over the whole
 * click table, so it is cached for twice the pool's TTL.
 */
function getReviveUrls(rule) {
    const key = `revive:urls:${rule.product}:${rule.minUsers}:${rule.requireScanned}`;
    return (0, poolCache_1.cached)(key, poolCache_1.TTL.pool * 2, async () => {
        await ensureClickedTable();
        // UNIQUE (user_id, url) on clicked_link: a row is a distinct worker.
        const { rows } = await exports.pool.query(`SELECT url FROM (
         SELECT url,
                count(*) FILTER (WHERE product IS DISTINCT FROM $1) AS others
           FROM clicked_link GROUP BY url) c
        WHERE c.others > $2
          AND NOT EXISTS (SELECT 1 FROM link_product_comment p WHERE p.url = c.url AND p.product <> $1)
          AND ($3::boolean = false OR EXISTS (SELECT 1 FROM link_comment_scan s WHERE s.url = c.url))`, [rule.product, rule.minUsers, rule.requireScanned]);
        return new Set(rows.map((r) => r.url));
    });
}
/**
 * The pool's links the rule brings back, for the feeds to take OUT of their
 * retired set. Only links the product can actually be served on: its genre,
 * and a platform where it is active — otherwise a worker would be handed a
 * revived link with no comment for it.
 */
async function reviveSet(videos) {
    const out = new Set();
    for (const rule of await getReviveRules()) {
        ;
        (await reviveSetFor(rule, videos)).forEach((u) => out.add(u));
    }
    return out;
}
/** The links ONE rule brings back (see reviveSet). */
async function reviveSetFor(rule, videos) {
    const out = new Set();
    if (!rule.enabled || !(0, config_1.isProduct)(rule.product))
        return out;
    const hit = await getReviveUrls(rule);
    if (hit.size === 0)
        return out;
    const genre = (0, config_1.genreOfProduct)(rule.product);
    // OUR COMMENTS STILL RETIRE IT: a revived link that the product's own
    // comments now crowd stays retired, so this never undoes the ratio rule.
    const ratio = await getOurRatioRuleFor(genre).catch(() => ({ pct: 0, min: 0 }));
    const crowded = new Set(ratio.pct > 0 ? await getOurRatioRetiredUrls(ratio.pct, ratio.min).catch(() => []) : []);
    const okPlatform = new Map();
    for (const v of videos) {
        const url = String(v.url ?? '');
        if (!url || !hit.has(url) || crowded.has(url) || (0, config_1.genreOfRow)(v) !== genre)
            continue;
        const p = String(v.platform ?? '');
        if (!okPlatform.has(p)) {
            okPlatform.set(p, (await activeProductsForPlatform(p).catch(() => [])).includes(rule.product));
        }
        if (okPlatform.get(p))
            out.add(url);
    }
    return out;
}
/**
 * Narrow the products that may be served on `url` by the rule: only the rule's
 * product on a covered link, and (when reserved) everything but it elsewhere.
 * Idempotent, so it is safe to apply twice on one request.
 */
async function applyReviveRule(url, products) {
    const list = [...products];
    const rules = (await getReviveRules().catch(() => [])).filter((r) => list.includes(r.product));
    if (rules.length === 0)
        return list;
    const reserved = new Set();
    for (const rule of rules) {
        const hit = await getReviveUrls(rule).catch(() => new Set());
        if (hit.has(url))
            return [rule.product];
        if (rule.reserved)
            reserved.add(rule.product);
    }
    return reserved.size ? list.filter((p) => !reserved.has(p)) : list;
}
/**
 * The distinct TikTok links clicked (served to a worker and opened) in
 * [from, to), for the automatic cycle's extract stage. Sorted, so the stage's
 * cursor walks the same list on every tick.
 */
async function getServedTiktokUrls(from, to) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(
    // NEWEST CLICK FIRST: the served-link check works through this list in order, so when it
    // is behind, the links a worker has just posted on are read before the older ones. The
    // order is fixed for a given window, so the check's cursor stays valid between ticks.
    `SELECT url FROM clicked_link
      WHERE platform = 'tiktok' AND clicked_at >= $1 AND clicked_at < $2
      GROUP BY url
      ORDER BY MAX(clicked_at) DESC, url`, [from, to]);
    return rows.map((r) => r.url);
}
function getUrlsWithProductComments() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    //
    // Watched. link_product_comment is rewritten for one link at a time, and only
    // by saveLinkScan, which stamps that link's link_comment_scan row in the same
    // breath — so "the links scanned since" is exactly "the links whose comments
    // may have changed", and only those are asked about again.
    return (0, poolCache_1.watched)('urlsWithOurs', {
        tables: ['link_comment_scan', 'link_product_comment'],
        checkMs: poolCache_1.TTL.scan,
        load: async () => {
            const at = await dbNow();
            const v = await getUrlsWithProductCommentsUncached();
            oursSet = new Set(v);
            watchMarks.urlsWithOurs = at;
            return v;
        },
        delta: async (_prev, ch) => {
            const mark = watchMarks.urlsWithOurs;
            if (!mark || !oursSet || ch.link_comment_scan?.del)
                return null;
            const at = await dbNow();
            const scanned = await urlsScannedSince(mark);
            if (scanned.length > 0) {
                const { rows } = await exports.pool.query(`SELECT DISTINCT url FROM link_product_comment
            WHERE product IS NOT NULL AND url = ANY($1::text[])`, [scanned]);
                for (const u of scanned)
                    oursSet.delete(u);
                for (const r of rows)
                    oursSet.add(r.url);
            }
            watchMarks.urlsWithOurs = at;
            return Array.from(oursSet);
        },
    });
}
let oursSet = null;
/** Every link whose scan was saved since `mark` (with the delta margin). */
async function urlsScannedSince(mark) {
    const { rows } = await exports.pool.query(`SELECT url FROM link_comment_scan WHERE scanned_at > $1::timestamptz - ${DELTA_MARGIN}`, [mark]);
    return rows.map((r) => r.url);
}
async function getUrlsWithProductCommentsUncached() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query("SELECT DISTINCT url FROM link_product_comment WHERE product IS NOT NULL");
    return rows.map((r) => r.url);
}
/** The database's own clock, as an ISO string.
 *
 * Freshness is compared against checked_at, which is written by now() on the
 * server. Taking the cutoff from the browser or a serverless instance instead
 * would drift, and a cutoff a few seconds in the future silently marks a whole
 * pass as stale. */
async function dbNow() {
    const { rows } = await exports.pool.query('SELECT now() AS now');
    return rows[0].now.toISOString();
}
/**
 * URLs already judged for this user/day, so a resumed pass skips them.
 *
 * `freshSince` is what stops a pass from reusing a verdict it did not make. A
 * link judged before that instant counts as UNJUDGED and gets read again, so
 * "check comment presence" means checking the links now rather than reprinting
 * what an earlier run concluded. Omit it to accept the ledger at any age, which
 * is what the per-link resume inside a single pass relies on.
 */
async function getJudgedLinks(userId, day, freshSince) {
    await ensureClickedTable();
    const { rows } = freshSince
        ? await exports.pool.query(`SELECT url FROM comment_presence_link
          WHERE user_id = $1 AND day = $2::date AND checked_at >= $3::timestamptz`, [userId, day, freshSince])
        : await exports.pool.query('SELECT url FROM comment_presence_link WHERE user_id = $1 AND day = $2::date', [userId, day]);
    return new Set(rows.map((r) => r.url));
}
/**
 * Every link judged for one user, newest day first, with the video's own
 * numbers alongside.
 *
 * The counts come from link_stat (the hearts refresh) and are simply null for
 * links it has not reached — a missing number is shown as unknown rather than
 * as zero, because zero views is a claim and we do not have the evidence.
 */
async function getPresenceLinks(userId, days = 7, limit = 400, 
/** One genre's products (the admin's switch); every genre when omitted. */
products) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT l.url, l.day, l.found, l.judgeable, l.comment_text, l.comment_total,
            s.heart_count, s.view_count, s.is_photo, l.checked_at,
            c.clicked_at, c.served_comment, c.product, t.title
       FROM comment_presence_link l
       LEFT JOIN link_stat s ON s.url = l.url
       LEFT JOIN link_title t ON t.url = l.url
       -- LATERAL with ORDER BY/LIMIT rather than min(): a user can have more
       -- than one click row for the same link, and this takes the whole
       -- earliest row so the comment matches the time it reports.
       LEFT JOIN LATERAL (
         SELECT ck.clicked_at, ck.served_comment, ck.product
           FROM clicked_link ck
          WHERE ck.user_id = l.user_id AND ck.url = l.url
            AND ck.clicked_at::date = l.day
          ORDER BY ck.clicked_at
          LIMIT 1
       ) c ON true
      WHERE l.user_id = $1 AND l.day >= (now() - ($2::int || ' days')::interval)::date
        AND ($4::text[] IS NULL OR EXISTS (
              SELECT 1 FROM clicked_link k
               WHERE k.user_id = l.user_id AND k.url = l.url AND k.product = ANY($4::text[])))
      ORDER BY l.day DESC, l.found DESC, l.url
      LIMIT $3`, [userId, days, Math.max(1, Math.min(1000, limit)), products?.length ? products : null]);
    return rows.map((r) => ({
        url: r.url,
        day: r.day.toISOString().slice(0, 10),
        found: r.found,
        judgeable: r.judgeable,
        text: r.comment_text,
        comments: r.comment_total,
        hearts: r.heart_count === null ? null : Number(r.heart_count),
        views: r.view_count === null ? null : Number(r.view_count),
        isPhoto: r.is_photo,
        checkedAt: r.checked_at.toISOString(),
        clickedAt: r.clicked_at ? r.clicked_at.toISOString() : null,
        assigned: r.served_comment,
        title: r.title,
        product: r.product,
    }));
}
/** Fill in a comment captured after the fact (older rows predate the column). */
async function setPresenceCommentText(userId, day, url, text, total) {
    await exports.pool.query(`UPDATE comment_presence_link
        SET comment_text = COALESCE($4, comment_text),
            comment_total = COALESCE($5, comment_total)
      WHERE user_id = $1 AND day = $2::date AND url = $3`, [userId, day, url, text, total]);
}
// ── The TikTok account behind a handle ───────────────────────────────────────
/**
 * Remember the numeric TikTok id a presence check saw on this user's comment.
 *
 * Stored against the handle it came from: if the user later changes their
 * profile link, the row no longer matches and is ignored, so the dashboard says
 * "unknown" rather than dating the account they used to have.
 */
async function recordTiktokAccount(userId, handle, uid) {
    if (!userId || !handle || !/^\d+$/.test(uid))
        return;
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO tiktok_account (user_id, handle, uid)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET
       handle = EXCLUDED.handle, uid = EXCLUDED.uid, seen_at = now()`, [userId, handle.toLowerCase(), uid]);
}
/** The YouTube / Reddit accounts a check has seen this user comment from. */
async function getPlatformAccounts(userId) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT platform, handle FROM platform_account WHERE user_id = $1', [userId]);
    return Object.fromEntries(rows.map((r) => [r.platform, r.handle]));
}
async function recordPlatformAccount(userId, platform, handle) {
    const h = String(handle ?? '').trim().toLowerCase();
    if (!userId || !platform || !h || h === '[deleted]')
        return;
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO platform_account (user_id, platform, handle) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, platform) DO UPDATE SET handle = EXCLUDED.handle, seen_at = now()`, [userId, platform, h]);
}
/**
 * Which of these handles belong to SOMEONE ELSE on this platform — learned by a
 * check, or (YouTube) registered on their profile. A comment by one of them is
 * not this user's, however closely its words match what this user was given:
 * two workers can be handed the same comment for the same post.
 */
async function handlesOwnedByOthers(userId, platform, handles) {
    const hs = Array.from(new Set(handles.map((h) => h.toLowerCase()).filter(Boolean)));
    if (hs.length === 0)
        return new Set();
    await Promise.all([ensureClickedTable(), ensureUserProfileTable()]);
    const { rows } = await exports.pool.query(`SELECT handle AS h FROM platform_account
      WHERE platform = $2 AND user_id <> $1 AND handle = ANY($3::text[])
     UNION
     SELECT lower(substring(youtube_url from '@([A-Za-z0-9._-]+)')) AS h FROM user_profile
      WHERE $2 = 'youtube' AND user_id <> $1
        AND lower(substring(youtube_url from '@([A-Za-z0-9._-]+)')) = ANY($3::text[])`, [userId, platform, hs]);
    return new Set(rows.map((r) => r.h));
}
/**
 * When each of these links was opened and which comment it was handed. Used to
 * recognise a YouTube / Reddit comment by its words and its timing.
 */
async function getClickHints(userId, urls) {
    const out = new Map();
    if (urls.length === 0)
        return out;
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, served_comment, clicked_at FROM clicked_link
      WHERE user_id = $1 AND url = ANY($2::text[])`, [userId, urls]);
    for (const r of rows) {
        out.set(r.url, { servedComment: r.served_comment, clickedAt: r.clicked_at.toISOString() });
    }
    return out;
}
/**
 * Every known TikTok id, by user id.
 *
 * VERIFICATION WINS. Both tables hold a (handle, uid) pair, and when they
 * disagree the registration one is the one that was watched: the worker
 * commented from the account they had registered, and the id came off that
 * comment. The scan-captured one is a by-product of judging something else and
 * can be stale — a worker who changed accounts has an old row in
 * tiktok_account until the next scan happens to notice.
 *
 * Callers still compare the handle against the profile before trusting either,
 * so a row describing an account the worker no longer uses is discarded there
 * rather than quietly dating the wrong account.
 */
async function getTiktokAccounts() {
    await Promise.all([ensureClickedTable(), ensureTiktokVerifyTable()]);
    const [seen, verified] = await Promise.all([
        exports.pool.query('SELECT user_id, handle, uid FROM tiktok_account'),
        exports.pool.query(
        // Only rows that actually carry an id: a 'too_new' verdict has one, but a
        // row written before the id could be read does not, and an empty uid
        // would overwrite a perfectly good scanned one with nothing.
        `SELECT user_id, handle, uid FROM tiktok_verification
        WHERE uid IS NOT NULL AND uid <> ''`),
    ]);
    // THE ACCOUNT THEY USE NOW. The row only shows an age for the handle on their
    // profile, so when someone switches accounts (the paused screen, a profile
    // edit) the id that matches the NEW handle has to win — a verified id for the
    // old account would otherwise hide a scanned one for the new account, and the
    // row would read "—" for an account we do know the age of.
    const current = new Map((await exports.pool
        .query('SELECT user_id, tiktok_url FROM user_profile WHERE tiktok_url IS NOT NULL')
        .catch(() => ({ rows: [] }))).rows.map((r) => [
        r.user_id,
        (String(r.tiktok_url ?? '').match(/@([^/?#\s]+)/)?.[1] ?? '').toLowerCase(),
    ]));
    const out = {};
    const put = (userId, row) => {
        const now = current.get(userId);
        const have = out[userId];
        // Replace what is there unless it matches the current handle and this does not.
        if (have && now && have.handle === now && row.handle !== now)
            return;
        out[userId] = row;
    };
    for (const r of seen.rows)
        put(r.user_id, { handle: String(r.handle).toLowerCase(), uid: r.uid, source: 'seen' });
    for (const r of verified.rows) {
        put(r.user_id, { handle: String(r.handle).toLowerCase(), uid: r.uid, source: 'verified' });
    }
    return out;
}
/**
 * A link where this user's comment was found, newest first.
 *
 * Used to learn the id for a user scored before it was being captured: one
 * re-read of a link already known to carry their comment is enough.
 */
async function getFoundPresenceLinks(userId, limit = 5) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(
    // DISTINCT ON, because one link judged on several days is several rows —
    // and a caller with four tries would spend them all re-reading it.
    `SELECT url FROM (
       SELECT DISTINCT ON (url) url, day, checked_at
         FROM comment_presence_link
        WHERE user_id = $1 AND found
        ORDER BY url, day DESC, checked_at DESC
     ) t
      ORDER BY t.day DESC, t.checked_at DESC
      LIMIT $2`, [userId, Math.max(1, Math.min(20, limit))]);
    return rows.map((r) => r.url);
}
async function saveJudgedLinks(userId, day, links, 
/** When the current pass began. Given, the day's totals count only verdicts
 *  from this pass — see the comment on the recompute below. */
freshSince, 
/**
 * Whether to recompute the day's score row from these verdicts.
 *
 * FALSE FOR A SAMPLE THAT IS NOT THE DAY. The per-user check reads a user's
 * last 100 links, which spans days and takes a slice of each: recomputing a
 * 400-link day from the nine of its links that fell inside that slice would
 * replace a day's score with a fragment of itself. The verdicts are still
 * written — they are real readings and the next sweep reuses them — but the
 * day row stays the sweep's business.
 */
refreshDay = true) {
    if (links.length === 0)
        return;
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO comment_presence_link (user_id, day, url, found, judgeable, comment_text, comment_total)
     SELECT $1, $2::date, u, f, j, t, n
       FROM unnest($3::text[], $4::bool[], $5::bool[], $6::text[], $7::int[]) AS x(u, f, j, t, n)
     ON CONFLICT (user_id, day, url) DO UPDATE SET
       found = EXCLUDED.found, judgeable = EXCLUDED.judgeable,
       -- COALESCE, so re-judging a link that came back unreadable this time
       -- does not erase the comment a previous pass captured.
       comment_text  = COALESCE(EXCLUDED.comment_text,  comment_presence_link.comment_text),
       comment_total = COALESCE(EXCLUDED.comment_total, comment_presence_link.comment_total),
       checked_at = now()`, [
        userId,
        day,
        links.map((l) => l.url),
        links.map((l) => l.found),
        links.map((l) => l.judgeable),
        links.map((l) => l.text ?? null),
        links.map((l) => l.total ?? null),
    ]);
    // The day row is a derived total, always recomputed from the ledger — so it
    // stays correct however many times a pass is interrupted and resumed.
    //
    // `freshSince` narrows that to the verdicts THIS pass made. It matters more
    // than it looks: the ledger accumulates a row for every link any pass ever
    // judged, and a day keeps growing while it is being swept, so an early pass
    // and a later one judge overlapping but different sets. One real user has 431
    // rows for a single day. Totalling all of them would mix a hundred readings
    // taken just now with three hundred taken hours ago and report the average as
    // today's score — precisely what a fresh check is supposed to stop.
    //
    // (This used to say the day was capped at 100 links. It no longer is: every
    // link opened that day is read — see lib/commentPresence.)
    if (!refreshDay)
        return;
    await exports.pool.query(freshSince
        ? `INSERT INTO comment_presence (user_id, day, checked, found, skipped)
         SELECT $1, $2::date,
                count(*) FILTER (WHERE judgeable)::int,
                count(*) FILTER (WHERE found)::int,
                count(*) FILTER (WHERE NOT judgeable)::int
           FROM comment_presence_link
          WHERE user_id = $1 AND day = $2::date AND checked_at >= $3::timestamptz
         ON CONFLICT (user_id, day) DO UPDATE SET
           checked = EXCLUDED.checked, found = EXCLUDED.found,
           skipped = EXCLUDED.skipped, updated_at = now()`
        : `INSERT INTO comment_presence (user_id, day, checked, found, skipped)
         SELECT $1, $2::date,
                count(*) FILTER (WHERE judgeable)::int,
                count(*) FILTER (WHERE found)::int,
                count(*) FILTER (WHERE NOT judgeable)::int
           FROM comment_presence_link WHERE user_id = $1 AND day = $2::date
         ON CONFLICT (user_id, day) DO UPDATE SET
           checked = EXCLUDED.checked, found = EXCLUDED.found,
           skipped = EXCLUDED.skipped, updated_at = now()`, freshSince ? [userId, day, freshSince] : [userId, day]);
}
/** One user's last day with a TikTok click, or null if they never clicked. */
async function getLastActiveDay(userId) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT max(clicked_at)::date AS d FROM clicked_link
      WHERE user_id = $1 AND url ILIKE '%tiktok.com%'`, [userId]);
    const d = rows[0]?.d;
    return d ? d.toISOString().slice(0, 10) : null;
}
/** Every judged link for one user/day, for the per-link report. */
async function getJudgedLinkRows(userId, day) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, found, judgeable FROM comment_presence_link
      WHERE user_id = $1 AND day = $2::date
      ORDER BY found DESC, url`, [userId, day]);
    return rows;
}
/**
 * A user's most recent TikTok links with the day each was opened, newest first.
 *
 * Spans days on purpose. The auto-block rule needs a sample of a fixed size, and
 * a light day would otherwise be judged on a handful of links — so a short day
 * is topped up from the days before it.
 */
async function getRecentClickedLinks(userId, limit, 
/**
 * Only links opened BEFORE this instant, which pins the window still.
 *
 * WITHOUT IT THE WINDOW RUNS AWAY FROM THE CHECK. "Their newest 300" is
 * measured from whenever you ask, and these users open 150-400 TikTok links a
 * day: a night's work judging 150 of them is undone by the next day's
 * clicking, which pushes every judged link out of the newest 300. Measured on
 * the real ledger, three users had judged exactly 150 links and had opened
 * exactly 150 since, so their windows were back to 300 unjudged. The nightly
 * check could therefore never finish anybody who was still working, and it
 * only ever blocks on a finished window.
 *
 * Pinned to the moment a check began, every run of that check reads the same
 * 300 links and the work accumulates until it is done.
 */
before) {
    await Promise.all([ensureClickedTable(), ensureUserProfileTable()]);
    // ONLY LINKS OPENED WITH THE ACCOUNT ON THEIR PROFILE NOW. Somebody who
    // switched TikTok accounts left every earlier link's comment under the old
    // one, so judging those against the new @username finds nothing and blocks
    // them for links they did comment on. Every comment check — Verify, Verify
    // all, the nightly sweep and the block verdict — reads its window from here.
    //
    // YouTube and Reddit links join the window once their keys are set (see
    // lib/platformComments). The account-change date is TikTok's alone: those two
    // are recognised by the comment they were handed, not by a profile handle.
    const { rows } = await exports.pool.query(`SELECT url, clicked_at::date AS day
       FROM clicked_link
      WHERE user_id = $1 AND ${(0, platformComments_1.verifiableUrlSql)('url')}
        AND ${notRemovalSql('url')}
        AND (url NOT ILIKE '%tiktok.com%' OR clicked_at >= COALESCE(
              (SELECT tiktok_changed_at FROM user_profile WHERE user_id = $1),
              '-infinity'::timestamptz))
        ${before ? 'AND clicked_at < $3::timestamptz' : ''}
      ORDER BY clicked_at DESC, url
      LIMIT $2`, before
        ? [userId, Math.max(1, Math.min(500, limit)), before]
        : [userId, Math.max(1, Math.min(500, limit))]);
    return rows.map((r) => ({ url: r.url, day: r.day.toISOString().slice(0, 10) }));
}
/**
 * How often the user's comment was found, over their newest N JUDGED links.
 *
 * FROM THE LEDGER ONLY. It reads verdicts already recorded and reads nothing from
 * TikTok, which is what makes it affordable: the rate rule needs a denominator of
 * 200, and judging 200 links on demand is ten minutes of requests per user. The
 * sweeps have already judged these links; this counts what they found.
 *
 * The consequence is that the rule applies only once 200 of somebody's recent
 * links have actually been judged, which on the real data is 31 users of 80. That
 * is the right way round: no verdict until there is evidence.
 *
 * NEWEST N JUDGED, not "judged among the newest N". A user opens links faster than
 * a sweep can read them, so the two differ by hundreds — and "their last 200
 * comments" means the last 200 that were actually looked at.
 *
 * Unjudgeable links are excluded from both halves of the fraction, exactly as they
 * are in the day scores: a video that would not load is not a missing comment.
 */
async function getRecentJudgedRate(userId, sample, pool_ = 500) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`WITH r AS (
       SELECT c.url, c.clicked_at::date AS day, c.clicked_at,
              row_number() OVER (ORDER BY c.clicked_at DESC) AS rn
         FROM clicked_link c
        WHERE c.user_id = $1 AND ${(0, platformComments_1.verifiableUrlSql)('c.url')} AND ${notRemovalSql('c.url')}
     ),
     j AS (
       SELECT l.found, row_number() OVER (ORDER BY r.clicked_at DESC) AS jn
         FROM r
         JOIN comment_presence_link l
           ON l.user_id = $1 AND l.url = r.url AND l.day = r.day
        WHERE r.rn <= $3 AND l.judgeable
     )
     SELECT count(*) AS judged, count(*) FILTER (WHERE found) AS found
       FROM j WHERE jn <= $2`, [userId, Math.max(1, sample), Math.max(1, Math.min(2000, pool_))]);
    const judged = Number(rows[0]?.judged ?? 0);
    const found = Number(rows[0]?.found ?? 0);
    return { judged, found, pct: judged > 0 ? Math.round((100 * found) / judged) : 0 };
}
/**
 * Judged links and comments found over the user's newest `pool_` TikTok clicks,
 * BY PRODUCT — the genre rule folds these into genres (genreOfProduct).
 *
 * The same window and the same ledger as getRecentJudgedRate, so the per-genre
 * numbers add up to the same kind of figure. A click with no product (one made
 * before products were recorded) has no genre and is left out.
 */
async function getRecentJudgedByProduct(userId, pool_ = 500) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`WITH r AS (
       SELECT c.url, c.clicked_at::date AS day, c.product,
              row_number() OVER (ORDER BY c.clicked_at DESC) AS rn
         FROM clicked_link c
        WHERE c.user_id = $1 AND ${(0, platformComments_1.verifiableUrlSql)('c.url')} AND ${notRemovalSql('c.url')}
     )
     SELECT r.product, count(*) AS judged, count(*) FILTER (WHERE l.found) AS found
       FROM r
       JOIN comment_presence_link l
         ON l.user_id = $1 AND l.url = r.url AND l.day = r.day
      WHERE r.rn <= $2 AND l.judgeable AND r.product IS NOT NULL AND r.product <> ''
      GROUP BY r.product`, [userId, Math.max(1, Math.min(2000, pool_))]);
    return rows.map((r) => ({ product: r.product, judged: Number(r.judged), found: Number(r.found) }));
}
// ── Genres paused for one worker ──────────────────────────────────────────
//
// The genre rule's milder outcome: a worker whose comments are missing on one
// genre's links but present on another's keeps working, on the genres they do
// comment on. One row per (user, genre) paused, with the numbers that paused it
// so the admin can see why. Lifted by the check when the genre recovers, or by
// the admin from the user's row.
let ensuredGenrePause = null;
function ensureGenrePauseTable() {
    if (!ensuredGenrePause) {
        ensuredGenrePause = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS user_genre_pause (
          user_id   TEXT NOT NULL,
          genre     TEXT NOT NULL,
          pct       INTEGER NOT NULL DEFAULT 0,
          judged    INTEGER NOT NULL DEFAULT 0,
          found     INTEGER NOT NULL DEFAULT 0,
          paused_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, genre)
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredGenrePause = null;
            throw e;
        });
    }
    return ensuredGenrePause;
}
/**
 * The genres this worker is not served. A test account is never paused,
 * whatever the table says — the same guarantee autoBlockStatus gives it.
 */
async function getUserPausedGenres(userId) {
    if (await isTestUser(userId).catch(() => false))
        return [];
    await ensureGenrePauseTable();
    const { rows } = await exports.pool.query('SELECT genre FROM user_genre_pause WHERE user_id = $1', [userId]);
    return rows.map((r) => r.genre);
}
/**
 * Last week's clicks grouped by the workers' CURRENT paused genres — the input
 * to balanceGenreWeights. Cached for ten minutes: it is read on every feed
 * request and changes only as pauses come and go.
 */
let balanceCache = null;
async function getGenreBalanceGroups() {
    if (balanceCache && Date.now() - balanceCache.at < 10 * 60 * 1000)
        return balanceCache.groups;
    await ensureGenrePauseTable();
    const { rows } = await exports.pool.query(`SELECT COALESCE(p.paused, '') AS paused, sum(c.n)::text AS clicks
       FROM (SELECT user_id, count(*) AS n FROM clicked_link
              WHERE clicked_at > now() - interval '7 days' GROUP BY user_id) c
       LEFT JOIN (SELECT user_id, string_agg(genre, ',' ORDER BY genre) AS paused
                    FROM user_genre_pause GROUP BY user_id) p ON p.user_id = c.user_id
      GROUP BY 1`);
    const groups = rows.map((r) => ({
        paused: r.paused ? r.paused.split(',') : [],
        clicks: Number(r.clicks) || 0,
    }));
    balanceCache = { at: Date.now(), groups };
    return groups;
}
/**
 * The genre weights ONE WORKER's list is built with: the admin's mix, tilted
 * so the team as a whole lands on it (balanceGenreWeights), minus this
 * worker's paused genres. Every feed — app, web, status counts — reads this.
 */
async function getServingGenreWeights(userId) {
    const [mix, groups, paused] = await Promise.all([
        getGenreMix().catch(() => null),
        getGenreBalanceGroups().catch(() => []),
        getUserPausedGenres(userId).catch(() => []),
    ]);
    return (0, config_1.withoutGenres)((0, config_1.balanceGenreWeights)((0, config_1.genreWeights)(mix), groups), paused);
}
/** Every worker's paused genres, for the admin list. */
async function getAllGenrePauses() {
    var _a;
    await ensureGenrePauseTable();
    const { rows } = await exports.pool.query('SELECT user_id, genre, pct, judged, found, paused_at FROM user_genre_pause ORDER BY genre');
    const out = {};
    for (const r of rows) {
        ;
        (out[_a = r.user_id] ?? (out[_a] = [])).push({
            genre: r.genre, pct: r.pct, judged: r.judged, found: r.found,
            pausedAt: r.paused_at.toISOString(),
        });
    }
    return out;
}
/** Pause these genres (numbers refreshed if already paused) and lift those. */
async function setGenrePauses(userId, pause, lift) {
    await ensureGenrePauseTable();
    if (pause.length > 0) {
        await exports.pool.query(`INSERT INTO user_genre_pause (user_id, genre, pct, judged, found)
       SELECT $1, g, p, j, f FROM unnest($2::text[], $3::int[], $4::int[], $5::int[]) AS x(g, p, j, f)
       ON CONFLICT (user_id, genre) DO UPDATE
         SET pct = EXCLUDED.pct, judged = EXCLUDED.judged, found = EXCLUDED.found`, [userId, pause.map((x) => x.genre), pause.map((x) => x.pct),
            pause.map((x) => x.judged), pause.map((x) => x.found)]);
    }
    if (lift.length > 0) {
        await exports.pool.query('DELETE FROM user_genre_pause WHERE user_id = $1 AND genre = ANY($2::text[])', [userId, lift]);
    }
}
/** The admin's lift: one genre, or every genre when `genre` is omitted. */
async function liftGenrePause(userId, genre) {
    await ensureGenrePauseTable();
    if (genre) {
        await exports.pool.query('DELETE FROM user_genre_pause WHERE user_id = $1 AND genre = $2', [userId, genre]);
    }
    else {
        await exports.pool.query('DELETE FROM user_genre_pause WHERE user_id = $1', [userId]);
    }
}
/**
 * Verdicts already in the ledger for these exact (day, url) pairs.
 *
 * `freshSince` drops anything judged before that instant, so a caller can treat
 * an older verdict as unjudged and read the video again. A comment can be
 * deleted, hidden or posted late, and none of that shows in a stored boolean —
 * so a check that says "as of now" has to ignore what an earlier pass concluded.
 */
/**
 * A single-quoted SQL literal for an identifier-ish value.
 *
 * Used only for the product name, which is matched against PRODUCTS before it
 * ever reaches here — but a literal built by hand still gets escaped, because the
 * next caller may not check.
 */
function quoteLiteral(v) {
    return `'${v.replace(/'/g, "''")}'`;
}
/**
 * The auto-block rules as the admin has set them, clamped into range.
 *
 * Stored in app_kv, one key each, because they are four small values that come
 * and go with a feature — which is what that table is for. Anything missing or
 * unreadable falls back to the default, so a half-written setting cannot leave
 * the check running on a nonsense threshold.
 */
async function getBlockRules() {
    await ensureClickedTable();
    const { rows } = await exports.pool
        .query(`SELECT key, value FROM app_kv
        WHERE key IN ('block_on', 'block_sample', 'block_ratio_sample', 'block_ratio_pct',
                      'block_genre_pct', 'block_genre_sample')`)
        .catch(() => ({ rows: [] }));
    const kv = new Map(rows.map((r) => [r.key, r.value]));
    return {
        // Explicit '0' is off; anything else, including no row at all, is on. A
        // switch that defaulted to OFF would quietly stop blocking after a wipe.
        on: (kv.get('block_on') ?? '1') !== '0',
        sample: (0, config_1.clampRule)(kv.get('block_sample'), 'sample'),
        ratioSample: (0, config_1.clampRule)(kv.get('block_ratio_sample'), 'ratioSample'),
        ratioMinPct: (0, config_1.clampRule)(kv.get('block_ratio_pct'), 'ratioMinPct'),
        genreMinPct: (0, config_1.clampRule)(kv.get('block_genre_pct'), 'genreMinPct'),
        genreSample: (0, config_1.clampRule)(kv.get('block_genre_sample'), 'genreSample'),
    };
}
/**
 * The part of the rules a GENRE can have its own value for: whether its links are judged at
 * all, and the genre rule's two numbers (rules 1 and 2 are about the whole account, so they
 * stay shared). Stored as `<key>:<genre>` next to the shared key; no row = follows the shared.
 */
exports.GENRE_RULE_KEYS = ['on', 'genreMinPct', 'genreSample'];
const GENRE_RULE_COLUMN = {
    on: 'block_on',
    genreMinPct: 'block_genre_pct',
    genreSample: 'block_genre_sample',
};
/** Every genre's OWN rule values (only the keys it has set), genre -> partial rules. */
async function getGenreBlockOverrides() {
    await ensureClickedTable();
    const { rows } = await exports.pool
        .query(`SELECT key, value FROM app_kv WHERE key LIKE 'block\\_%:%'`)
        .catch(() => ({ rows: [] }));
    const out = {};
    for (const r of rows) {
        const [col, genre] = r.key.split(':');
        const k = exports.GENRE_RULE_KEYS.find((x) => GENRE_RULE_COLUMN[x] === col);
        if (!k || !genre)
            continue;
        const o = (out[genre] ?? (out[genre] = {}));
        if (k === 'on')
            o.on = r.value !== '0';
        else
            o[k] = (0, config_1.clampRule)(r.value, k);
    }
    return out;
}
/** The rules as ONE genre sees them: its own values where it has them, the shared ones elsewhere. */
async function getBlockRulesForGenre(genre) {
    const [shared, over] = await Promise.all([getBlockRules(), getGenreBlockOverrides()]);
    const mine = over[genre] ?? {};
    return {
        rules: { ...shared, ...mine },
        own: exports.GENRE_RULE_KEYS.filter((k) => mine[k] !== undefined),
    };
}
/** Drop a genre's own rule values so it follows the shared ones again. */
async function resetGenreBlockRules(genre) {
    await ensureClickedTable();
    await exports.pool.query('DELETE FROM app_kv WHERE key = ANY($1::text[])', [
        exports.GENRE_RULE_KEYS.map((k) => `${GENRE_RULE_COLUMN[k]}:${genre}`),
    ]);
}
/** Save a GENRE's own rule values (only the keys given), clamped; returns that genre's rules. */
async function saveGenreBlockRules(genre, v) {
    await ensureClickedTable();
    const pairs = [];
    if (typeof v.on === 'boolean')
        pairs.push([`block_on:${genre}`, v.on ? '1' : '0']);
    if (v.genreMinPct !== undefined)
        pairs.push([`block_genre_pct:${genre}`, String((0, config_1.clampRule)(v.genreMinPct, 'genreMinPct'))]);
    if (v.genreSample !== undefined)
        pairs.push([`block_genre_sample:${genre}`, String((0, config_1.clampRule)(v.genreSample, 'genreSample'))]);
    if (pairs.length) {
        await exports.pool.query(`INSERT INTO app_kv (key, value, updated_at)
       SELECT k, v, now() FROM unnest($1::text[], $2::text[]) AS x(k, v)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [pairs.map((x) => x[0]), pairs.map((x) => x[1])]);
    }
    return getBlockRulesForGenre(genre);
}
/** Save the rules, clamped, and return what was actually stored. */
async function saveBlockRules(v) {
    await ensureClickedTable();
    const current = await getBlockRules();
    const next = {
        on: typeof v.on === 'boolean' ? v.on : current.on,
        sample: v.sample === undefined ? current.sample : (0, config_1.clampRule)(v.sample, 'sample'),
        ratioSample: v.ratioSample === undefined
            ? current.ratioSample
            : (0, config_1.clampRule)(v.ratioSample, 'ratioSample'),
        ratioMinPct: v.ratioMinPct === undefined
            ? current.ratioMinPct
            : (0, config_1.clampRule)(v.ratioMinPct, 'ratioMinPct'),
        genreMinPct: v.genreMinPct === undefined
            ? current.genreMinPct
            : (0, config_1.clampRule)(v.genreMinPct, 'genreMinPct'),
        genreSample: v.genreSample === undefined
            ? current.genreSample
            : (0, config_1.clampRule)(v.genreSample, 'genreSample'),
    };
    const pairs = [
        ['block_on', next.on ? '1' : '0'],
        ['block_sample', String(next.sample)],
        ['block_ratio_sample', String(next.ratioSample)],
        ['block_ratio_pct', String(next.ratioMinPct)],
        ['block_genre_pct', String(next.genreMinPct)],
        ['block_genre_sample', String(next.genreSample)],
    ];
    await exports.pool.query(`INSERT INTO app_kv (key, value, updated_at)
     SELECT k, v, now() FROM unnest($1::text[], $2::text[]) AS x(k, v)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [pairs.map((x) => x[0]), pairs.map((x) => x[1])]);
    return next;
}
async function getJudgedVerdicts(userId, pairs, freshSince) {
    const out = new Map();
    if (pairs.length === 0)
        return out;
    await ensureClickedTable();
    // THE TEXT COMES BACK TOO. It was captured when the link was judged, and a
    // report that can only say "commented" is a boolean the admin has to take on
    // trust — with the words, they can see what was actually posted, and the same
    // rows give the tally of which comments are being used and how often.
    const { rows } = await exports.pool.query(`SELECT url, day, found, judgeable, comment_text
       FROM comment_presence_link
      WHERE user_id = $1
        AND (url, day) IN (
          SELECT u, d::date FROM unnest($2::text[], $3::text[]) AS x(u, d)
        )
        ${freshSince ? 'AND checked_at >= $4::timestamptz' : ''}`, freshSince
        ? [userId, pairs.map((p) => p.url), pairs.map((p) => p.day), freshSince]
        : [userId, pairs.map((p) => p.url), pairs.map((p) => p.day)]);
    for (const r of rows) {
        out.set(`${r.day.toISOString().slice(0, 10)}|${r.url}`, {
            found: r.found,
            judgeable: r.judgeable,
            text: r.comment_text,
        });
    }
    return out;
}
/**
 * Which comments were found on these links, and on how many of them each one was.
 *
 * NOTHING NEW IS STORED. Every found comment's text has been written to
 * comment_presence_link since the day the check started capturing it, so this
 * counts what is already there — which means the tally cannot drift from the
 * links it came from, and it is right the moment a check finishes.
 *
 * GROUPED CASE- AND SPACE-BLIND, because the same comment posted twice is the
 * same comment: "Purify text passed mine" and "purify text passed mine  " are one
 * row with a count of two. The spelling shown is the first one recorded.
 *
 * The frequency is the point. One comment on forty links is a person pasting the
 * same line all day, which reads as automation to anybody looking; forty comments
 * on forty links is somebody working through the bank as intended.
 */
async function getFoundComments(userId, pairs) {
    if (pairs.length === 0)
        return [];
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT min(comment_text) AS text, count(*) AS count,
            count(DISTINCT day) AS days, min(day) AS first_day, max(day) AS last_day
       FROM comment_presence_link
      WHERE user_id = $1
        AND found
        AND comment_text IS NOT NULL
        AND btrim(comment_text) <> ''
        AND (url, day) IN (
          SELECT u, d::date FROM unnest($2::text[], $3::text[]) AS x(u, d)
        )
      GROUP BY lower(btrim(comment_text))
      ORDER BY count(*) DESC, min(comment_text)`, [userId, pairs.map((p) => p.url), pairs.map((p) => p.day)]);
    return rows.map((r) => ({
        text: r.text,
        count: Number(r.count),
        days: Number(r.days),
        firstDay: r.first_day.toISOString().slice(0, 10),
        lastDay: r.last_day.toISOString().slice(0, 10),
    }));
}
async function saveCommentPresence(userId, day, v) {
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO comment_presence (user_id, day, checked, found, skipped)
     VALUES ($1, $2::date, $3, $4, $5)
     ON CONFLICT (user_id, day) DO UPDATE SET
       checked = EXCLUDED.checked, found = EXCLUDED.found,
       skipped = EXCLUDED.skipped, updated_at = now()`, [userId, day, v.checked, v.found, v.skipped]);
}
/** The last `days` days of scores for every user, newest day first. */
/** One user's day rows, oldest first — the shape a trend line wants. */
/**
 * Presence per (user, day) for ONE GENRE, rebuilt from the per-link rows.
 *
 * comment_presence holds one total per user-day across every genre, so it
 * cannot be cut. comment_presence_link can: each row is one clicked link, and
 * the click it came from is stamped with the product it was for. Counted
 * exactly as the totals are (judgeable / found / not judgeable).
 */
async function presenceDaysForProducts(products, opts) {
    await ensureClickedTable();
    const params = [products];
    const conds = [
        `EXISTS (SELECT 1 FROM clicked_link ck
              WHERE ck.user_id = l.user_id AND ck.url = l.url AND ck.product = ANY($1::text[]))`,
    ];
    if (opts.userId) {
        params.push(opts.userId);
        conds.push(`l.user_id = $${params.length}`);
    }
    if (opts.days) {
        params.push(opts.days);
        conds.push(`l.day >= (now() - ($${params.length}::int || ' days')::interval)::date`);
    }
    const { rows } = await exports.pool.query(`SELECT l.user_id, l.day,
            count(*) FILTER (WHERE l.judgeable)::int AS checked,
            count(*) FILTER (WHERE l.found)::int AS found,
            count(*) FILTER (WHERE NOT l.judgeable)::int AS skipped
       FROM comment_presence_link l
      WHERE ${conds.join(' AND ')}
      GROUP BY l.user_id, l.day
      ORDER BY l.day DESC`, params);
    return rows;
}
async function getPresenceHistoryForUser(userId, days, 
/** One genre's products (the admin's switch); every genre when omitted. */
products) {
    await ensureClickedTable();
    const rows = products?.length
        ? (await presenceDaysForProducts(products, { userId, days })).reverse()
        : (await exports.pool.query(`SELECT day, checked, found, skipped FROM comment_presence
            WHERE user_id = $1 AND day >= (now() - ($2::int || ' days')::interval)::date
            ORDER BY day`, [userId, days])).rows;
    return rows.map((r) => ({
        day: r.day.toISOString().slice(0, 10),
        checked: r.checked,
        found: r.found,
        skipped: r.skipped,
        // Null, not 0: a day nothing could be judged on is a gap in the line, and
        // drawing it at zero would invent a collapse that never happened.
        pct: r.checked > 0 ? Math.round((100 * r.found) / r.checked) : null,
    }));
}
async function getPresenceHistory(days, 
/** One genre's products (the admin's switch); every genre when omitted. */
products) {
    await ensureClickedTable();
    const rows = products?.length
        ? await presenceDaysForProducts(products, { days })
        : (await exports.pool.query(`SELECT user_id, day, checked, found, skipped FROM comment_presence
            WHERE day >= (now() - ($1::int || ' days')::interval)::date
            ORDER BY day DESC`, [days])).rows;
    const out = {};
    for (const r of rows) {
        ;
        (out[r.user_id] = out[r.user_id] ?? []).push({
            day: r.day.toISOString().slice(0, 10),
            checked: r.checked,
            found: r.found,
            skipped: r.skipped,
            // A day where nothing could be judged has no percentage — it must not
            // read as 0%, which would drag the average down for a scraping failure.
            pct: r.checked > 0 ? Math.round((100 * r.found) / r.checked) : null,
        });
    }
    return out;
}
/**
 * The badge number: the MEAN OF THE DAILY percentages, not found/checked overall.
 *
 * Averaging the days weights every working day equally, so one heavy day cannot
 * drown out a week of light ones. Days with nothing judgeable are left out.
 */
async function getPresenceAverages(
/** One genre's products (the admin's switch); every genre when omitted. */
products) {
    var _a;
    await ensureClickedTable();
    if (products?.length) {
        // The same average of per-day percentages, over this genre's days.
        const acc = {};
        for (const r of await presenceDaysForProducts(products, {})) {
            if (r.checked <= 0)
                continue;
            const a = (acc[_a = r.user_id] ?? (acc[_a] = { sum: 0, n: 0 }));
            a.sum += (100 * r.found) / r.checked;
            a.n++;
        }
        const out = {};
        for (const [u, a] of Object.entries(acc))
            out[u] = { pct: Math.round(a.sum / a.n), days: a.n };
        return out;
    }
    const { rows } = await exports.pool.query(`SELECT user_id,
            avg(100.0 * found / NULLIF(checked, 0))::text AS pct,
            count(*) FILTER (WHERE checked > 0)::text AS days
       FROM comment_presence
      GROUP BY user_id`);
    const out = {};
    for (const r of rows) {
        const days = Number(r.days);
        if (days > 0 && r.pct !== null)
            out[r.user_id] = { pct: Math.round(Number(r.pct)), days };
    }
    return out;
}
// ── Link audience categories ─────────────────────────────────────────────────
/**
 * The category of ONE link, or null when it has never been categorised.
 *
 * Serving a comment needs this one row, not the 150k-row map getLinkCategories
 * returns — that is a page-load's worth of data to answer a question about a
 * single URL, on the hottest path there is (every click).
 */
async function getLinkCategory(url) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT category FROM link_category WHERE url = $1', [url]);
    return rows[0]?.category ?? null;
}
/** The categories of a specific set of links, as { url: category }. */
async function getLinkCategoriesFor(urls) {
    if (urls.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, category FROM link_category WHERE url = ANY($1::text[])', [urls]);
    const out = {};
    for (const r of rows)
        out[r.url] = r.category;
    return out;
}
/** Every categorised URL -> its category. */
function getLinkCategories() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    //
    // Watched: 56 MB that changes when the categoriser runs. Each decision is
    // stamped (decided_at), so only the ones made since are read again.
    return watchStamped('linkCategories', 'link_category', poolCache_1.TTL.pool, getLinkCategoriesUncached, async (prev, mark) => {
        const { rows } = await exports.pool.query(`SELECT url, category FROM link_category WHERE decided_at > $1::timestamptz - ${DELTA_MARGIN}`, [mark]);
        for (const r of rows)
            prev[r.url] = r.category;
    });
}
async function getLinkCategoriesUncached() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, category FROM link_category');
    const out = {};
    for (const r of rows)
        out[r.url] = r.category;
    return out;
}
async function countLinkCategories() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT category, count(*)::text AS n FROM link_category GROUP BY category');
    const out = {};
    for (const r of rows)
        out[r.category] = Number(r.n);
    return out;
}
async function saveLinkCategories(rows) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('linkCategories');
    const clean = rows.filter((r) => r.url && r.category);
    if (clean.length === 0)
        return 0;
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO link_category (url, category)
     SELECT u, c FROM unnest($1::text[], $2::text[]) AS x(u, c)
     ON CONFLICT (url) DO UPDATE SET category = EXCLUDED.category, decided_at = now()`, [clean.map((r) => r.url), clean.map((r) => r.category)]);
    return rowCount ?? 0;
}
/** Wipe every decision, so the next pass re-reads the whole pool. */
async function clearLinkCategories() {
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query('DELETE FROM link_category');
    return rowCount ?? 0;
}
// ── Channel bios ─────────────────────────────────────────────────────────────
function getChannelBios() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    // Watched: only the bios written since (updated_at) are read again.
    return watchStamped('channelBios', 'channel_bio', poolCache_1.TTL.pool, getChannelBiosUncached, async (prev, mark) => {
        const { rows } = await exports.pool.query(`SELECT handle, bio FROM channel_bio WHERE updated_at > $1::timestamptz - ${DELTA_MARGIN}`, [mark]);
        for (const r of rows)
            prev[r.handle] = r.bio;
    });
}
async function getChannelBiosUncached() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT handle, bio FROM channel_bio');
    const out = {};
    for (const r of rows)
        out[r.handle] = r.bio;
    return out;
}
async function saveChannelBios(rows) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('channelBios');
    const clean = rows.filter((r) => r.handle && r.bio);
    if (clean.length === 0)
        return 0;
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO channel_bio (handle, bio)
     SELECT h, b FROM unnest($1::text[], $2::text[]) AS x(h, b)
     ON CONFLICT (handle) DO UPDATE SET bio = EXCLUDED.bio, updated_at = now()`, [clean.map((r) => r.handle.toLowerCase()), clean.map((r) => r.bio.slice(0, 500))]);
    return rowCount ?? 0;
}
/**
 * Harvest channel bios out of the verify staging list into channel_bio.
 *
 * verify_link holds the bio per LINK; this collapses it to one row per channel so
 * the bio survives the merge that drops it. Runs before a categorise pass.
 */
async function harvestChannelBios() {
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO channel_bio (handle, bio)
     SELECT lower(account), (array_agg(bio ORDER BY length(bio) DESC))[1]
     FROM verify_link
     WHERE COALESCE(account, '') <> '' AND COALESCE(bio, '') <> ''
     GROUP BY lower(account)
     ON CONFLICT (handle) DO UPDATE SET bio = EXCLUDED.bio, updated_at = now()`);
    return rowCount ?? 0;
}
/** `AND b.genre = $n` when a genre is given, else nothing. */
function genreClause(genre, params, lead) {
    if (!genre || !(0, config_1.isGenre)(genre))
        return '';
    params.push(genre);
    return ` ${lead} b.genre = $${params.length}`;
}
/** One window of the block list, plus how many rows match the search. */
async function getBlockedLinksPage(opts) {
    await ensureClickedTable();
    const q = (opts.q ?? '').trim();
    // ILIKE on url OR title; the pattern is parameterised, so a % or _ typed into
    // the search box is a literal wildcard rather than an injection risk.
    const params = q ? [`%${q}%`] : [];
    const where = (q ? `WHERE (b.url ILIKE $1 OR COALESCE(t.title, '') ILIKE $1)` : '') +
        genreClause(opts.genre, params, q ? 'AND' : 'WHERE');
    const order = opts.sort === 'oldest' ? 'b.blocked_at ASC' : opts.sort === 'url' ? 'b.url ASC' : 'b.blocked_at DESC';
    const countSql = `SELECT count(*)::text AS n FROM blocked_link b
                    LEFT JOIN link_title t ON t.url = b.url ${where}`;
    const { rows: cnt } = await exports.pool.query(countSql, params);
    const sql = `SELECT b.url, b.blocked_at, COALESCE(t.title, '') AS title, b.genre,
                      b.reason, b.reason_note
               FROM blocked_link b
               LEFT JOIN link_title t ON t.url = b.url
               ${where}
               ORDER BY ${order}
               LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    const { rows } = await exports.pool.query(sql, [...params, Math.max(1, Math.min(500, opts.limit)), Math.max(0, opts.offset)]);
    return {
        matched: Number(cnt[0]?.n ?? 0),
        rows: rows.map((r) => ({
            url: r.url,
            blockedAt: r.blocked_at.toISOString(),
            title: r.title ?? '',
            genre: r.genre,
            reason: r.reason ?? null,
            reasonNote: r.reason_note ?? null,
        })),
    };
}
/**
 * The block list collapsed to one row per channel.
 *
 * 100k blocked links is unreadable link by link, but "which channels have I been
 * rejecting, and how heavily" is a question the list can actually answer — and
 * it is the view you want before unblocking, since a block is almost always a
 * judgement about a channel rather than one video.
 *
 * Links with no channel in the URL (YouTube video ids) are excluded: they cannot
 * be grouped, and showing them as one giant "unknown" row would be noise.
 */
async function getBlockedChannels(opts) {
    await ensureClickedTable();
    const q = (opts.q ?? '').trim();
    // The handle, pulled straight out of the URL. Kept in one expression so the
    // count, the ordering and the rows can never disagree about what a channel is.
    const HANDLE = `substring(b.url from 'tiktok\\.com/@([A-Za-z0-9._]+)/')`;
    const params = q ? [`%${q}%`] : [];
    const where = (q
        ? `WHERE ${HANDLE} IS NOT NULL AND (b.url ILIKE $1 OR ${HANDLE} ILIKE $1)`
        : `WHERE ${HANDLE} IS NOT NULL`) + genreClause(opts.genre, params, 'AND');
    const { rows: cnt } = await exports.pool.query(`SELECT count(*)::text AS n, COALESCE(sum(c), 0)::text AS links
       FROM (SELECT count(*) AS c FROM blocked_link b ${where} GROUP BY ${HANDLE}) g`, params);
    // 'url' sorts alphabetically by handle; the date sorts use the channel's most
    // recent block, which is what "newest blocked" means for a group.
    const order = opts.sort === 'oldest'
        ? 'max(b.blocked_at) ASC'
        : opts.sort === 'url'
            ? `${HANDLE} ASC`
            : 'max(b.blocked_at) DESC';
    const { rows } = await exports.pool.query(`SELECT ${HANDLE} AS handle,
            count(*)::text AS n,
            max(b.blocked_at) AS last_blocked,
            (array_agg(b.url ORDER BY b.blocked_at DESC))[1] AS sample_url
       FROM blocked_link b
       ${where}
      GROUP BY ${HANDLE}
      ORDER BY ${order}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, Math.max(1, Math.min(500, opts.limit)), Math.max(0, opts.offset)]);
    return {
        matched: Number(cnt[0]?.n ?? 0),
        links: Number(cnt[0]?.links ?? 0),
        rows: rows.map((r) => ({
            handle: r.handle,
            blocked: Number(r.n),
            lastBlocked: r.last_blocked.toISOString(),
            sampleUrl: r.sample_url,
        })),
    };
}
/** Every blocked URL belonging to these channels — backs a whole-channel unblock. */
async function getBlockedUrlsForChannels(handles, genre) {
    const clean = handles.map((h) => h.replace(/^@/, '').trim()).filter(Boolean);
    if (clean.length === 0)
        return [];
    await ensureClickedTable();
    const params = [clean.map((h) => h.toLowerCase())];
    const { rows } = await exports.pool.query(`SELECT DISTINCT b.url FROM blocked_link b
      WHERE lower(substring(b.url from 'tiktok\\.com/@([A-Za-z0-9._]+)/')) = ANY($1::text[])` +
        genreClause(genre, params, 'AND'), params);
    return rows.map((r) => r.url);
}
/** Every URL matching the search — backs "select all matching". */
async function getBlockedLinkUrls(q, genre) {
    await ensureClickedTable();
    const term = (q ?? '').trim();
    const params = term ? [`%${term}%`] : [];
    const sql = (term
        ? `SELECT DISTINCT b.url FROM blocked_link b LEFT JOIN link_title t ON t.url = b.url
         WHERE (b.url ILIKE $1 OR COALESCE(t.title, '') ILIKE $1)`
        : 'SELECT DISTINCT b.url FROM blocked_link b') +
        genreClause(genre, params, term ? 'AND' : 'WHERE');
    const { rows } = await exports.pool.query(sql, params);
    return rows.map((r) => r.url);
}
/**
 * Lift the block on many URLs at once. Returns how many blocks were removed.
 *
 * Only the named genre's blocks (one genre, or a lookup per URL); a block the
 * same link carries for another genre stays. With no genre at all, every
 * genre's block on these URLs goes — kept for callers that mean exactly that.
 */
async function unblockLinks(urls, genre) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('blockedUrls');
    const clean = urls.map((u) => String(u).trim()).filter(Boolean);
    if (clean.length === 0)
        return 0;
    await ensureClickedTable();
    if (genre === undefined) {
        const { rowCount } = await exports.pool.query('DELETE FROM blocked_link WHERE url = ANY($1::text[])', [clean]);
        return rowCount ?? 0;
    }
    const genres = await resolveGenres(clean, genre);
    const { rowCount } = await exports.pool.query(`DELETE FROM blocked_link b USING unnest($1::text[], $2::text[]) AS x(url, genre)
      WHERE b.url = x.url AND b.genre = x.genre`, [clean, genres]);
    return rowCount ?? 0;
}
/** Every block, as (url, genre). Cached: a whole-table read on every pool request. */
function getBlockedPairs() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    //
    // WATCHED, AND APPENDED TO. This was the most-repeated download of all — 32 MB
    // a minute per instance — and a block is only ever ADDED in the normal run of
    // things, so between full loads just the blocks made since (blocked_at) are
    // read. An unblock is a delete, and a delete reloads the lot.
    return (0, poolCache_1.watched)('blockedUrls', {
        tables: ['blocked_link'],
        checkMs: poolCache_1.TTL.blocked,
        load: async () => {
            await ensureClickedTable();
            const at = await dbNow();
            void ensureDeltaIndexes();
            const { rows } = await exports.pool.query(`SELECT url, genre, blocked_at > now() - ${BLOCK_RECENT} AS recent FROM blocked_link`);
            // Only the newest blocks can come back in a delta's margin, so only they
            // need remembering to keep a pair from being listed twice.
            recentBlocks = new Set();
            const pairs = new Array(rows.length);
            for (let i = 0; i < rows.length; i++) {
                const r = rows[i];
                if (r.recent)
                    recentBlocks.add(`${r.genre}\n${r.url}`);
                pairs[i] = { url: r.url, genre: r.genre };
            }
            watchMarks.blockedUrls = at;
            return pairs;
        },
        delta: async (prev, ch) => {
            const mark = watchMarks.blockedUrls;
            // An update only ever fills in a block's account, which is not read here.
            if (!mark || !recentBlocks || ch.blocked_link?.del)
                return null;
            const at = await dbNow();
            const { rows } = await exports.pool.query(`SELECT url, genre FROM blocked_link WHERE blocked_at > $1::timestamptz - ${DELTA_MARGIN}`, [mark]);
            for (const r of rows) {
                const k = `${r.genre}\n${r.url}`;
                if (recentBlocks.has(k))
                    continue;
                recentBlocks.add(k);
                prev.push({ url: r.url, genre: r.genre });
            }
            watchMarks.blockedUrls = at;
            return prev;
        },
    });
}
/** Wider than the delta margin, so the first delta after a load cannot miss its overlap. */
const BLOCK_RECENT = `interval '15 minutes'`;
let recentBlocks = null;
/**
 * Every URL blocked in ANY genre.
 *
 * For the questions that are about having SEEN a video rather than serving it:
 * the extractor's "already past this one" mark, the per-channel blocked counts.
 * NOT for filtering what is served — use getBlockedPoolUrls for that, or a
 * link blocked as unrelated to humanizers disappears from the website pool too.
 */
async function getBlockedUrls() {
    return Array.from(new Set((await getBlockedPairs()).map((p) => p.url)));
}
/**
 * The URLs blocked FOR THE GENRE THE POOL FILES THEM UNDER — what every serve
 * path withholds.
 *
 * A link is in exactly one genre's pool, so it is blocked for serving when its
 * block is that genre's. A URL the pool does not hold is checked against the
 * default genre, which is harmless either way: there is nothing to serve.
 */
async function getBlockedPoolUrls() {
    // THE POOL IS A TABLE (pool_link), so the join is the database's job: the blocks that
    // belong to a link actually in the pool, under that link's own genre - a few
    // thousand URLs - instead of every block there is (372k rows) sent here to be
    // matched against the pool in JavaScript. Falls back to that if the table is not
    // there or is empty.
    const viaTable = await blockedPoolUrlsFromTable().catch(() => null);
    if (viaTable)
        return viaTable;
    const [pairs, index] = await Promise.all([getBlockedPairs(), (0, videos_1.getPoolGenreIndex)()]);
    // Worked out once per change, not once per request: it walks every block
    // there is, and both inputs are the same objects until one of them changes.
    const m = blockedPoolMemo;
    if (m && m.pairs === pairs && m.n === pairs.length && m.index === index)
        return m.out.slice();
    const out = new Set();
    for (const p of pairs) {
        if ((index.get(p.url) ?? config_1.DEFAULT_GENRE) === p.genre)
            out.add(p.url);
    }
    blockedPoolMemo = { pairs, n: pairs.length, index, out: Array.from(out) };
    return blockedPoolMemo.out.slice();
}
function blockedPoolUrlsFromTable() {
    return (0, poolCache_1.cached)('blockedPoolFromTable', poolCache_1.TTL.blocked, async () => {
        const { rows: probe } = await exports.pool.query('SELECT count(*)::text AS n FROM (SELECT 1 FROM pool_link LIMIT 1) t');
        if (Number(probe[0]?.n ?? 0) === 0)
            return null;
        await ensureClickedTable();
        const { rows } = await exports.pool.query(`SELECT DISTINCT p.url
         FROM blocked_link b
         JOIN pool_link p ON p.url = b.url
        WHERE b.genre = CASE WHEN p.data->>'genre' = ANY($1::text[]) THEN p.data->>'genre' ELSE $2 END`, [config_1.GENRES, config_1.DEFAULT_GENRE]);
        return rows.map((r) => r.url);
    });
}
/**
 * How many blocked links each channel has (any genre, in the pool or not), keyed the way
 * the Links page keys a channel ('tiktok:handle'). The page wanted every blocked
 * URL just to count them by channel; the database counts them instead.
 */
function getBlockedChannelCounts() {
    return (0, poolCache_1.cached)('blockedChannelCounts', poolCache_1.TTL.blocked, async () => {
        await ensureClickedTable();
        const { rows } = await exports.pool.query(`SELECT ch, COUNT(*)::int AS n FROM (
         SELECT DISTINCT url,
                CASE
                  WHEN url ~* 'tiktok\.com/@[A-Za-z0-9._]+' THEN 'tiktok:' || lower(substring(url from '(?i)tiktok\.com/@([A-Za-z0-9._]+)'))
                  WHEN url ~* 'youtube\.com/@[A-Za-z0-9._-]+' THEN 'youtube:' || lower(substring(url from '(?i)youtube\.com/@([A-Za-z0-9._-]+)'))
                  WHEN url ~* 'instagram\.com/[A-Za-z0-9._]+/(p|reel)/' THEN 'instagram:' || lower(substring(url from '(?i)instagram\.com/([A-Za-z0-9._]+)/(?:p|reel)/'))
                END AS ch
           FROM blocked_link) t
        WHERE ch IS NOT NULL
        GROUP BY ch`);
        const out = {};
        for (const r of rows)
            out[r.ch] = r.n;
        return out;
    });
}
let blockedPoolMemo = null;
/** url → the genres it is blocked in. For rows that carry their own genre. */
async function getBlockedIndex() {
    const m = new Map();
    for (const p of await getBlockedPairs()) {
        const s = m.get(p.url) ?? new Set();
        s.add(p.genre);
        m.set(p.url, s);
    }
    return m;
}
/** Every broken URL, for filtering. */
async function getBrokenUrls() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url FROM broken_link');
    return rows.map((r) => r.url);
}
/** A page of broken links, newest first, for the modal. */
async function getBrokenLinks(limit = 200, offset = 0) {
    await ensureClickedTable();
    const [page, count] = await Promise.all([
        exports.pool.query(`SELECT url, reason, misses, first_seen, last_checked
         FROM broken_link ORDER BY first_seen DESC, url LIMIT $1 OFFSET $2`, [limit, offset]),
        exports.pool.query('SELECT COUNT(*)::int AS n FROM broken_link'),
    ]);
    return {
        rows: page.rows.map((r) => ({
            url: r.url,
            reason: r.reason,
            misses: r.misses,
            firstSeen: String(r.first_seen),
            lastChecked: String(r.last_checked),
        })),
        total: count.rows[0]?.n ?? 0,
    };
}
/**
 * Record a dead reading.
 *
 * A link only BECOMES broken once it has read dead `threshold` times running —
 * the same empty response comes back from a rate limit, so one reading is a
 * suspicion, not a verdict. Returns how many links crossed the threshold on
 * this call.
 */
async function recordBrokenReadings(urls, reason, threshold) {
    if (urls.length === 0)
        return 0;
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`INSERT INTO broken_link (url, reason, misses)
     SELECT u, $2, 1 FROM unnest($1::text[]) AS u
     ON CONFLICT (url) DO UPDATE
       SET misses = broken_link.misses + 1, reason = $2, last_checked = now()
     RETURNING url, misses`, [urls, reason.slice(0, 120)]);
    return rows.filter((r) => r.misses >= threshold).length;
}
/**
 * Clear a link's dead readings — it answered.
 *
 * Called for every link that reads ALIVE, not only for ones already listed:
 * that is what makes a run of near-misses reset instead of accumulating across
 * unrelated passes until an intermittent link is condemned.
 */
async function clearBrokenReadings(urls) {
    if (urls.length === 0)
        return 0;
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query('DELETE FROM broken_link WHERE url = ANY($1::text[])', [urls]);
    return rowCount ?? 0;
}
/** URLs whose dead readings have reached the threshold — the ones withheld. */
async function getConfirmedBrokenUrls(threshold) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url FROM broken_link WHERE misses >= $1', [threshold]);
    return rows.map((r) => r.url);
}
/** Upsert refreshed counts. Null fields leave the stored value alone. */
async function saveLinkStats(stats) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('linkStats');
    const clean = stats.filter((s) => s.url && (s.hearts !== null || s.views !== null || (s.isPhoto ?? null) !== null));
    if (clean.length === 0)
        return 0;
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO link_stat (url, heart_count, view_count, is_photo)
     SELECT u, h, v, p FROM unnest($1::text[], $2::bigint[], $3::bigint[], $4::boolean[]) AS x(u, h, v, p)
     ON CONFLICT (url) DO UPDATE SET
       heart_count = COALESCE(EXCLUDED.heart_count, link_stat.heart_count),
       view_count  = COALESCE(EXCLUDED.view_count,  link_stat.view_count),
       is_photo    = COALESCE(EXCLUDED.is_photo,    link_stat.is_photo),
       fetched_at  = now()`, [
        clean.map((s) => s.url),
        clean.map((s) => s.hearts),
        clean.map((s) => s.views),
        clean.map((s) => s.isPhoto ?? null),
    ]);
    return rowCount ?? 0;
}
function getLinkStats() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    // Watched: only the counts refreshed since (fetched_at) are read again.
    return watchStamped('linkStats', 'link_stat', poolCache_1.TTL.pool, getLinkStatsUncached, async (prev, mark) => {
        const { rows } = await exports.pool.query(`SELECT url, heart_count, view_count, is_photo, fetched_at FROM link_stat
        WHERE fetched_at > $1::timestamptz - ${DELTA_MARGIN}`, [mark]);
        for (const r of rows)
            prev[r.url] = linkStatOf(r);
    });
}
function linkStatOf(r) {
    return {
        // bigint comes back as a string from pg; Number is safe at these magnitudes.
        hearts: r.heart_count === null ? null : Number(r.heart_count),
        views: r.view_count === null ? null : Number(r.view_count),
        isPhoto: r.is_photo,
        fetchedAt: r.fetched_at.toISOString(),
    };
}
async function getLinkStatsUncached() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, heart_count, view_count, is_photo, fetched_at FROM link_stat');
    const out = {};
    for (const r of rows)
        out[r.url] = linkStatOf(r);
    return out;
}
/** How many links already have refreshed counts — drives the progress bar. */
async function countLinkStats() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT count(*)::text AS n FROM link_stat');
    return Number(rows[0]?.n ?? 0);
}
function getLinkTitles() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    //
    // Watched: the biggest download there is (135 MB), and an upload only ever
    // adds or re-stamps a few thousand of its rows (fetched_at) — so those are
    // all that is read again.
    return watchStamped('linkTitles', 'link_title', poolCache_1.TTL.pool, getLinkTitlesUncached, async (prev, mark) => {
        const { rows } = await exports.pool.query(`SELECT url, title FROM link_title WHERE fetched_at > $1::timestamptz - ${DELTA_MARGIN}`, [mark]);
        for (const r of rows) {
            if (r.title && !(0, titleFilter_1.isGenericTitle)(r.title))
                prev[r.url] = r.title;
            else
                delete prev[r.url];
        }
    });
}
async function getLinkTitlesUncached() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, title FROM link_title');
    const out = {};
    // Skip previously-cached login-wall placeholders ("Login • Instagram", …) so
    // they never display and the link becomes eligible for re-fetching.
    for (const r of rows)
        if (r.title && !(0, titleFilter_1.isGenericTitle)(r.title))
            out[r.url] = r.title;
    return out;
}
// Bulk-save fetched titles (upsert). Returns how many rows were written.
async function saveLinkTitles(titles) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('linkTitles');
    const entries = Object.entries(titles).filter(([u, t]) => u && t && !(0, titleFilter_1.isGenericTitle)(t));
    if (entries.length === 0)
        return 0;
    await ensureClickedTable();
    const urls = entries.map((e) => e[0]);
    const vals = entries.map((e) => String(e[1]).slice(0, 500));
    const { rowCount } = await exports.pool.query(`INSERT INTO link_title (url, title)
     SELECT u, t FROM unnest($1::text[], $2::text[]) AS x(u, t)
     ON CONFLICT (url) DO UPDATE SET title = EXCLUDED.title, fetched_at = now()`, [urls, vals]);
    return rowCount ?? 0;
}
// Distinct-user "unrelated" flag count per URL (for the admin links page).
function getUnrelatedCountsByUrl() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    return (0, poolCache_1.watched)('unrelatedCounts', {
        tables: ['unrelated_link'],
        checkMs: poolCache_1.TTL.clicks,
        load: getUnrelatedCountsByUrlUncached,
    });
}
async function getUnrelatedCountsByUrlUncached() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, COUNT(*)::int AS n FROM unrelated_link GROUP BY url`);
    const out = {};
    for (const r of rows)
        out[r.url] = r.n;
    return out;
}
// Count of links THIS user clicked today (server day, UTC), grouped by platform.
async function getTodayClickCountsByPlatform(userId) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT platform, COUNT(*) AS count
     FROM clicked_link
     WHERE user_id = $1 AND clicked_at >= date_trunc('day', now())
     GROUP BY platform`, [userId]);
    const out = {};
    for (const r of rows)
        out[r.platform ?? 'unknown'] = Number(r.count);
    return out;
}
// Click timestamps (epoch ms) per platform within the last hour — used to seed
// the client's rolling hourly-quota tracking.
// Click timestamps (ms) per platform within the given lookback window. The
// window defaults to 1 hour but can be widened to cover the largest configured
// per-platform wait window, so the client can apply each platform's own window.
async function getHourlyClickTimes(userId, lookbackMs = 60 * 60 * 1000) {
    var _a;
    await ensureClickedTable();
    const secs = Math.max(1, Math.round(lookbackMs / 1000));
    const { rows } = await exports.pool.query(`SELECT platform, (extract(epoch from clicked_at) * 1000)::bigint::text AS ts
     FROM clicked_link
     WHERE user_id = $1 AND clicked_at >= now() - ($2::int * interval '1 second')
     ORDER BY clicked_at`, [userId, secs]);
    const out = {};
    for (const r of rows)
        (out[_a = r.platform] ?? (out[_a] = [])).push(Number(r.ts));
    return out;
}
// How many links this user opened on a platform within `windowMs` (server-side
// cap). Defaults to the last hour.
async function countRecentClicks(userId, platform, windowMs = 60 * 60 * 1000, 
/** Only this genre's clicks, for a genre that has a quota of its own. */
genre) {
    await ensureClickedTable();
    const secs = Math.max(1, Math.round(windowMs / 1000));
    // A click is a genre's by the product served on it; one with no product is a
    // default-genre click, as everywhere else.
    const products = genre ? (0, config_1.productsInGenre)(genre) : null;
    const { rows } = await exports.pool.query(`SELECT COUNT(*)::int AS n FROM clicked_link
     WHERE user_id = $1 AND platform = $2 AND clicked_at >= now() - ($3::int * interval '1 second')` +
        (products ? ` AND (product = ANY($4::text[])${genre === config_1.DEFAULT_GENRE ? ' OR product IS NULL' : ''})` : ''), products ? [userId, platform, secs, products] : [userId, platform, secs]);
    return rows[0]?.n ?? 0;
}
/**
 * Record that a user opened a link.
 *
 * `product` is the product whose COMMENT WAS SERVED for this link — the one copied
 * to the user's clipboard when they tapped Next. That is the only thing a click is
 * attributed to: users are not assigned to products, they work for all of them, so
 * there is no assignment to fall back on. A click with no served comment is stored
 * with a NULL product and counts toward no product.
 */
async function recordClick(userId, url, searchQuery, platform, product, servedComment) {
    await ensureClickedTable();
    // NOT INVALIDATING THE CLICK COUNTS HERE, and it is a decision rather than an
    // oversight. A click is the one write that happens thousands of times a day;
    // dropping the cached counts on each would defeat the cache entirely and put
    // the full-table aggregate back on the request path, which is the thing that
    // cost 58% of the database bill. The counts ride their 60-second TTL instead:
    // they feed retirement thresholds and ordering, where a minute behind moves
    // nothing anybody can see.
    const forProduct = product ?? null;
    await exports.pool.query(`INSERT INTO clicked_link (user_id, url, search_query, platform, product, served_comment)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, url) DO NOTHING`, [userId, url, searchQuery, platform, forProduct, servedComment ?? null]);
}
// ── Clicks inside an "only links with none of ours" session ─────────────────
// See the clean_session_click table. Only written while that setting is on, and
// wiped whenever it is switched, so it never outlives the session it belongs to.
/** Note that this user opened this link during the current ON session. */
async function recordCleanSessionClick(userId, url) {
    await ensureClickedTable();
    await exports.pool.query(`INSERT INTO clean_session_click (user_id, url) VALUES ($1, $2)
     ON CONFLICT (user_id, url) DO NOTHING`, [userId, url]);
}
/** What this user has opened during the current ON session. */
async function getCleanSessionClicks(userId) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query("SELECT url FROM clean_session_click WHERE user_id = $1", [userId]);
    return rows.map((r) => r.url);
}
/**
 * Start a new session: forget everything the last one recorded.
 *
 * Called on BOTH transitions. Off is the one the ask names, but clearing on the
 * way in is what actually guarantees "after the last time the button was turned
 * on" — if the setting were ever switched on twice without an off in between,
 * the old session's clicks would otherwise still be suppressing links.
 */
async function clearCleanSessionClicks() {
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query("DELETE FROM clean_session_click");
    return rowCount ?? 0;
}
// ── Per-platform link limits (admin-configurable quota + wait window) ─────────
let ensuredPlatformLimit = null;
function ensurePlatformLimitTable() {
    if (!ensuredPlatformLimit) {
        ensuredPlatformLimit = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS platform_limit (
          platform     TEXT PRIMARY KEY,
          hourly_limit INT    NOT NULL,   -- links per window; <= 0 means unlimited
          window_ms    BIGINT NOT NULL,   -- rolling window / wait time
          enabled        BOOLEAN NOT NULL DEFAULT true, -- hourly quota switch
          retire_enabled BOOLEAN NOT NULL DEFAULT true, -- link-retirement switch
          harvest_enabled BOOLEAN NOT NULL DEFAULT true, -- automatic channel extraction
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Existing installs: all default to true so nothing changes until the
        -- admin switches a platform off explicitly.
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS retire_enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS harvest_enabled BOOLEAN NOT NULL DEFAULT true;
        -- A genre's OWN rule for a platform. No row = the genre follows platform_limit,
        -- so nothing changes for a genre until the admin edits it with the genre switch on.
        CREATE TABLE IF NOT EXISTS platform_limit_genre (
          genre           TEXT    NOT NULL,
          platform        TEXT    NOT NULL,
          hourly_limit    INT     NOT NULL,
          window_ms       BIGINT  NOT NULL,
          enabled         BOOLEAN NOT NULL,
          retire_enabled  BOOLEAN NOT NULL,
          harvest_enabled BOOLEAN NOT NULL,
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (genre, platform)
        );
        -- Retirement numbers (NULL = the built-in default for that platform): likes / divisor = users
        -- needed (divisor 0 = a flat number), never fewer than retire_min.
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS retire_divisor INT;
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS retire_min INT;
        ALTER TABLE platform_limit_genre ADD COLUMN IF NOT EXISTS retire_divisor INT;
        ALTER TABLE platform_limit_genre ADD COLUMN IF NOT EXISTS retire_min INT;
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredPlatformLimit = null;
            throw e;
        });
    }
    return ensuredPlatformLimit;
}
// Every platform's quota rule, filling defaults for platforms with no saved row.
async function getPlatformLimits(genre) {
    await ensurePlatformLimitTable();
    const { rows } = await exports.pool.query(`SELECT platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min
       FROM platform_limit`);
    const saved = new Map(rows.map((r) => [
        r.platform,
        {
            limit: r.hourly_limit,
            windowMs: Number(r.window_ms),
            enabled: r.enabled !== false,
            retireEnabled: r.retire_enabled !== false,
            harvestEnabled: r.harvest_enabled !== false,
            retireDivisor: r.retire_divisor ?? (0, config_1.defaultRetireParams)(r.platform).divisor,
            retireMin: r.retire_min ?? (0, config_1.defaultRetireParams)(r.platform).floor,
        },
    ]));
    const out = {};
    for (const p of config_1.CLICK_PLATFORMS) {
        const d = (0, config_1.defaultRetireParams)(p);
        out[p] = saved.get(p) ?? { ...config_1.DEFAULT_PLATFORM_LIMIT, retireDivisor: d.divisor, retireMin: d.floor };
    }
    // FOR A GENRE: its own row where it has one, the shared rule where it does not.
    if (genre) {
        const own = (await getGenreLimitOverrides())[genre] ?? {};
        for (const p of config_1.CLICK_PLATFORMS)
            out[p] = own[p] ? { ...own[p], custom: true } : { ...out[p], custom: false };
    }
    return out;
}
/** Every genre's own platform rules: genre -> platform -> rule. Only rows the admin saved. */
async function getGenreLimitOverrides() {
    var _a;
    await ensurePlatformLimitTable();
    const { rows } = await exports.pool.query(`SELECT genre, platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min
       FROM platform_limit_genre`);
    const out = {};
    for (const r of rows) {
        ;
        (out[_a = r.genre] ?? (out[_a] = {}))[r.platform] = {
            limit: r.hourly_limit,
            windowMs: Number(r.window_ms),
            enabled: r.enabled !== false,
            retireEnabled: r.retire_enabled !== false,
            harvestEnabled: r.harvest_enabled !== false,
            retireDivisor: r.retire_divisor ?? (0, config_1.defaultRetireParams)(r.platform).divisor,
            retireMin: r.retire_min ?? (0, config_1.defaultRetireParams)(r.platform).floor,
        };
    }
    return out;
}
/** Drop a genre's own rules (one platform, or all of them) so it follows the shared ones again. */
async function resetGenreLimits(genre, platform) {
    await ensurePlatformLimitTable();
    (0, poolCache_1.invalidate)('platformLimits');
    if (platform) {
        await exports.pool.query('DELETE FROM platform_limit_genre WHERE genre = $1 AND platform = $2', [genre, platform]);
    }
    else {
        await exports.pool.query('DELETE FROM platform_limit_genre WHERE genre = $1', [genre]);
    }
}
// One platform's rule (server-side click cap), for a genre when one is given.
async function getPlatformLimit(platform, genre) {
    const all = await getPlatformLimits(genre);
    return all[platform] ?? { ...config_1.DEFAULT_PLATFORM_LIMIT };
}
// ── Which product a link advertises next ────────────────────────────
//
// ONE PRODUCT PER VIDEO. Whichever of our products already leads a video's
// comment section gets every further comment on that video, so a reader sees one
// product recommended repeatedly rather than four arguing.
//
// A video with none of ours yet is assigned a product FROM THE URL, not at
// random: the same video hands every user the same product from the very first
// click, before any count exists to read. A random draw would give the first few
// concurrent clicks different products and start the video off split — exactly
// what this is meant to prevent. Across the pool the hash spreads products
// evenly, so each product ends up owning its share of videos.
//
// This REPLACES two earlier rules. It replaces the purifytext-first rule
// (config.FIRST_ON_EMPTY_PRODUCT): serving purifytext to every empty link would
// make purifytext the leader on every video and no other product would ever hold
// one. And it replaces the random draw that followed, which was chosen so that
// concurrent users got different products on the same video — the opposite of
// what is wanted now.
/**
 * Does this link already carry a given product's comment?
 *
 * TWO sources, because either alone gets it wrong:
 *
 *   • link_product_comment — what the extraction actually FOUND on the video.
 *     Proof, but only for links that have been scanned, which most have not.
 *   • clicked_link.product — what we have SERVED for the video. Not proof that
 *     anyone posted it, but it is the only signal that exists between serving a
 *     comment and the next scan finding it, which can be days.
 *
 * Without the served half, every user opening the same fresh link would be
 * handed the same product until a scan caught up: five people, five identical
 * comments on one video.
 *
 * One round trip: both EXISTS run in a single statement, and each stops at its
 * first matching row.
 */
async function linkHasProduct(url, product) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT (
       EXISTS (SELECT 1 FROM link_product_comment WHERE url = $1 AND product = $2)
       OR
       EXISTS (SELECT 1 FROM clicked_link WHERE url = $1 AND product = $2)
     ) AS has`, [url, product]);
    return rows[0]?.has === true;
}
/**
 * How many of OUR comments the extraction found on each link, per product.
 *
 * One row per (url, product, rank) is stored, so counting the rows counts the
 * comments — a video carrying three purifytext comments reports 3, not 1.
 *
 * Only links that have been extracted appear at all. A missing url means "never
 * looked at", which is a different thing from "none found" and is shown that way.
 */
function getProductCommentCountsByUrl() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    // Watched, by the links scanned since — see getUrlsWithProductComments.
    return (0, poolCache_1.watched)('ourCountsByUrl', {
        tables: ['link_comment_scan', 'link_product_comment'],
        checkMs: poolCache_1.TTL.scan,
        load: async () => {
            const at = await dbNow();
            const v = await getProductCommentCountsByUrlUncached();
            watchMarks.ourCountsByUrl = at;
            return v;
        },
        delta: async (prev, ch) => {
            var _a;
            const mark = watchMarks.ourCountsByUrl;
            if (!mark || ch.link_comment_scan?.del)
                return null;
            const at = await dbNow();
            const scanned = await urlsScannedSince(mark);
            if (scanned.length > 0) {
                const { rows } = await exports.pool.query(`SELECT url, product, COUNT(*)::int AS n
             FROM link_product_comment
            WHERE url = ANY($1::text[])
            GROUP BY url, product`, [scanned]);
                // A re-scan replaces a link's comments wholesale, so its entry is too.
                for (const u of scanned)
                    delete prev[u];
                for (const r of rows)
                    (prev[_a = r.url] ?? (prev[_a] = {}))[r.product] = r.n;
            }
            watchMarks.ourCountsByUrl = at;
            return prev;
        },
    });
}
async function getProductCommentCountsByUrlUncached() {
    var _a;
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, product, COUNT(*)::int AS n
       FROM link_product_comment
      GROUP BY url, product`);
    const out = {};
    for (const r of rows) {
        ;
        (out[_a = r.url] ?? (out[_a] = {}))[r.product] = r.n;
    }
    return out;
}
/**
 * How many comments each of our products has on one link.
 *
 * TWO sources added together, for the same reason linkHasProduct reads both:
 *
 *   • link_product_comment — what a scan actually FOUND on the video. Proof,
 *     but only for links that have been scanned, and 94% never have been.
 *   • clicked_link.product — what we have SERVED for the video. Not proof that
 *     anyone posted it, but between serving a comment and the next scan finding
 *     it there is nothing else, and that gap runs to days.
 *
 * Found-only would leave almost every link at all-zero, so no product could ever
 * lead and the rule would never fire. Summing does double-count a served comment
 * that a later scan then finds — which inflates the leader, and the leader is
 * what we are trying to identify, so it pushes the right way.
 */
/**
 * One product's comments ON ONE LINK, for spreading styles there
 * (lib/commentStyleSig pickForLink): `found` are the ones the comment scan
 * verified on the video, `served` the ones handed out for it. One round trip.
 */
async function getLinkCommentTexts(url, product) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT 'found' AS src, text FROM link_product_comment
      WHERE url = $1 AND product = $2 AND text IS NOT NULL AND btrim(text) <> ''
     UNION ALL
     SELECT 'served' AS src, served_comment AS text FROM clicked_link
      WHERE url = $1 AND product = $2 AND served_comment IS NOT NULL AND btrim(served_comment) <> ''`, [url, product]);
    return {
        found: rows.filter((r) => r.src === 'found').map((r) => r.text),
        served: rows.filter((r) => r.src === 'served').map((r) => r.text),
    };
}
async function getProductCountsForUrl(url) {
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT product, COUNT(*)::int AS n FROM (
       SELECT product FROM link_product_comment WHERE url = $1 AND product IS NOT NULL
       UNION ALL
       SELECT product FROM clicked_link WHERE url = $1 AND product IS NOT NULL
     ) t
     GROUP BY product`, [url]);
    const out = {};
    for (const r of rows)
        out[r.product] = r.n;
    return out;
}
exports.DEFAULT_PRIORITY_SERVE = {
    enabled: false,
    order: [],
    tries: 3,
    blockExhausted: { humanizer: true },
};
const PRIORITY_KEY = 'priority_serve';
function clampPriorityServe(v) {
    const o = (v && typeof v === 'object' ? v : {});
    const order = [];
    for (const p of Array.isArray(o.order) ? o.order : []) {
        const id = String(p ?? '').trim().toLowerCase();
        if (id && !order.includes(id))
            order.push(id);
    }
    const t = Math.round(Number(o.tries));
    // A setting saved before the switch existed reads as the default.
    let blockExhausted = { ...exports.DEFAULT_PRIORITY_SERVE.blockExhausted };
    if (o.blockExhausted && typeof o.blockExhausted === 'object') {
        blockExhausted = {};
        for (const [g, on] of Object.entries(o.blockExhausted)) {
            const key = String(g).trim().toLowerCase();
            if (key)
                blockExhausted[key] = on === true;
        }
    }
    return {
        enabled: o.enabled === true,
        order,
        tries: Number.isFinite(t) ? Math.min(1000, Math.max(1, t)) : exports.DEFAULT_PRIORITY_SERVE.tries,
        blockExhausted,
    };
}
function getPriorityServe() {
    return (0, poolCache_1.cached)('priorityServe', poolCache_1.TTL.blocked, async () => {
        const raw = await getAppState(PRIORITY_KEY).catch(() => null);
        if (!raw)
            return { ...exports.DEFAULT_PRIORITY_SERVE };
        try {
            return clampPriorityServe(JSON.parse(raw));
        }
        catch {
            return { ...exports.DEFAULT_PRIORITY_SERVE };
        }
    });
}
async function setPriorityServe(v) {
    const s = clampPriorityServe(v);
    await setAppState(PRIORITY_KEY, JSON.stringify(s));
    (0, poolCache_1.invalidate)('priorityServe');
    return s;
}
/** The candidates in the admin's order; any not listed after them, by name. */
function priorityOrder(candidates, order) {
    const listed = order.filter((p) => candidates.includes(p));
    const rest = candidates.filter((p) => !order.includes(p)).sort();
    return [...listed, ...rest];
}
/**
 * The priority rule's choice for one link, given the per-product counts of
 * comments FOUND on it and of times SERVED on it. Pure, so the rule can be
 * checked without a database. null only for no candidates.
 */
function choosePriorityProduct(candidates, s, found, served, 
/** Block when every product is used up (the genre's switch); else go round again. */
blockExhausted = true) {
    const ranked = priorityOrder(candidates, s.order);
    if (ranked.length === 0)
        return null;
    // LOCKED: one of ours was found on the video.
    let best = null;
    let bestN = 0;
    for (const p of ranked) {
        const n = found[p] ?? 0;
        if (n > bestN) {
            best = p;
            bestN = n;
        }
    }
    if (best)
        return { product: best, locked: true, exhausted: false };
    // EXHAUSTED: every product has had its tries and none of OURS is on the
    // video — of any product, active or not, so a link that does carry one of
    // our comments is never given up on. The link is not served again (see
    // retirePriorityExhausted).
    const tries = Math.max(1, s.tries);
    const anyFound = Object.values(found).some((n) => n > 0);
    if (blockExhausted && !anyFound && ranked.every((p) => (served[p] ?? 0) >= tries)) {
        return { product: ranked[ranked.length - 1], locked: false, exhausted: true };
    }
    // TRYING: the first product that has not had its turn in the current round
    // (with blocking off, past the last product it starts again from the top).
    const round = Math.min(...ranked.map((p) => Math.floor((served[p] ?? 0) / tries)));
    const product = ranked.find((p) => (served[p] ?? 0) < tries * (round + 1)) ?? ranked[0];
    return { product, locked: false, exhausted: false };
}
/** Is blocking used-up links on for the genre these products belong to? */
function priorityBlocksFor(s, candidates) {
    const genre = candidates.length ? (0, config_1.genreOfProduct)(candidates[0]) : config_1.DEFAULT_GENRE;
    return s.blockExhausted?.[genre] === true;
}
/** Why a link was blocked by priority serving (blocked_link.reason). */
exports.PRIORITY_EXHAUSTED_REASON = 'priority_exhausted';
/**
 * A link that priority serving gave up on, and was blocked for it, turned out
 * to carry one of our comments after all — the last try's comment, read by the
 * served-link check after the block. The block is lifted, and the link is
 * locked to that product on its next serve. Hand blocks are never touched.
 */
async function unblockPriorityExhausted(url) {
    await ensureClickedTable();
    const { rowCount } = await exports.pool.query('DELETE FROM blocked_link WHERE url = $1 AND reason = $2', [url, exports.PRIORITY_EXHAUSTED_REASON]);
    if (rowCount)
        (0, poolCache_1.invalidate)('blockedUrls');
    return rowCount ?? 0;
}
/** How many links priority serving has blocked, per genre. */
async function getPriorityBlockedCounts() {
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT genre, COUNT(*)::int AS n FROM blocked_link WHERE reason = $1 GROUP BY genre', [exports.PRIORITY_EXHAUSTED_REASON]);
    const out = {};
    for (const r of rows)
        out[r.genre] = r.n;
    return out;
}
/** The links priority serving blocked, newest first. One genre, or all. */
async function getPriorityBlockedLinks(genre = '', limit = 2000) {
    await ensureClickedTable();
    const params = [exports.PRIORITY_EXHAUSTED_REASON, Math.max(1, Math.min(5000, limit))];
    let where = 'b.reason = $1';
    if (genre && (0, config_1.isGenre)(genre)) {
        params.push(genre);
        where += ` AND b.genre = $${params.length}`;
    }
    const { rows } = await exports.pool.query(`SELECT b.url, b.genre, b.blocked_at, COALESCE(t.title, '') AS title, b.reason_note
       FROM blocked_link b LEFT JOIN link_title t ON t.url = b.url
      WHERE ${where}
      ORDER BY b.blocked_at DESC
      LIMIT $2`, params);
    return rows.map((r) => ({
        url: r.url,
        genre: r.genre,
        blockedAt: r.blocked_at.toISOString(),
        title: r.title ?? '',
        note: r.reason_note ?? null,
    }));
}
/** The priority rule for one link, read from the database. */
async function pickPriorityProductForUrl(url, candidates, s) {
    const setting = s ?? (await getPriorityServe());
    await ensureClickedTable();
    const [f, c] = await Promise.all([
        exports.pool.query(`SELECT product, COUNT(*)::int AS n FROM link_product_comment
        WHERE url = $1 AND product IS NOT NULL GROUP BY product`, [url]),
        exports.pool.query(`SELECT product, COUNT(*)::int AS n FROM clicked_link
        WHERE url = $1 AND product IS NOT NULL GROUP BY product`, [url]),
    ]);
    const found = {};
    for (const r of f.rows)
        found[r.product] = r.n;
    const served = {};
    for (const r of c.rows)
        served[r.product] = r.n;
    return choosePriorityProduct(candidates, setting, found, served, priorityBlocksFor(setting, candidates));
}
/** Stable 32-bit hash of a string — same URL, same number, every process. */
function hashUrl(url) {
    let h = 2166136261;
    for (let i = 0; i < url.length; i++) {
        h ^= url.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}
/**
 * Pick the product whose comment should be served next for `url`.
 *
 * The product already leading this video's comment section, so one product
 * dominates it. With nothing on the video yet, the URL itself decides — see the
 * note above this section for why that is a hash and not a draw.
 *
 * A product that is no longer active is ignored even if it leads, or an admin
 * turning a product off would leave every video it owns stuck on it.
 *
 * Returns null only when there are no products to choose from.
 */
async function pickFairProductForUrl(url, candidates) {
    // The revive rule first (see ReviveRule): a covered link goes to its product
    // whatever leads it, and a reserved product stays off every other link.
    // PRIORITY SERVING, when the admin has it on (see PriorityServe above) —
    // TIKTOK LINKS ONLY: every other platform keeps the usual pick.
    //
    // It REPLACES the revive rule on those links, so it runs on the full list.
    // A reserved revive product would otherwise be the only product on the links
    // it covers (and those links blocked after its tries, the top products never
    // tried) and missing from every other link (blocked before it was tried).
    const priority = await getPriorityServe().catch(() => null);
    if (priority?.enabled && (0, config_1.platformFromUrl)(url) === 'tiktok' && candidates.length > 0) {
        const pick = await pickPriorityProductForUrl(url, candidates, priority).catch(() => null);
        if (pick?.exhausted)
            return null;
        if (pick)
            return pick.product;
    }
    const products = await applyReviveRule(url, candidates).catch(() => [...candidates]);
    if (products.length === 0)
        return null;
    // Ordered, so the hash maps a URL to the same product on every call. The
    // active list arrives in whatever order the query returned it.
    const active = [...products].sort();
    // A read failure must not silently reshuffle a video that already has a
    // leader, so it falls through to the hash — which at least keeps every user
    // of that video on one product, the same one, until the database is back.
    const counts = await getProductCountsForUrl(url).catch(() => ({}));
    let best = null;
    let bestN = 0;
    for (const p of active) {
        const n = counts[p] ?? 0;
        // Strictly greater: on a tie the earlier product in the sorted list holds
        // the lead rather than the two swapping back and forth.
        if (n > bestN) {
            best = p;
            bestN = n;
        }
    }
    if (best)
        return best;
    return active[hashUrl(url) % active.length] ?? null;
}
function getEffectivePlatformLimits() {
    // Cached: see lib/poolCache. This is a whole-table read and it used to
    // run on every request that touched the link pool.
    return (0, poolCache_1.cached)('platformLimits', poolCache_1.TTL.pool, getEffectivePlatformLimitsUncached);
}
async function getEffectivePlatformLimitsUncached() {
    const raw = await getPlatformLimits().catch(() => ({}));
    const limits = {};
    const enforced = new Set();
    const retirePlatforms = new Set();
    for (const [p, rule] of Object.entries(raw)) {
        const hourlyOn = rule.enabled !== false;
        if (hourlyOn)
            enforced.add(p);
        if (rule.retireEnabled !== false)
            retirePlatforms.add(p);
        // Hourly not enforced → advertise it as unlimited so nothing downstream locks.
        limits[p] = { ...rule, limit: hourlyOn ? rule.limit : 0 };
    }
    const byGenre = {};
    const overrides = await getGenreLimitOverrides().catch(() => ({}));
    for (const [g, own] of Object.entries(overrides)) {
        const gl = {};
        const ge = new Set();
        const gr = new Set();
        for (const p of Object.keys(raw)) {
            const rule = own[p] ?? raw[p];
            if (rule.enabled !== false)
                ge.add(p);
            if (rule.retireEnabled !== false)
                gr.add(p);
            gl[p] = { ...rule, limit: rule.enabled !== false ? rule.limit : 0 };
        }
        byGenre[g] = { limits: gl, enforced: ge, retirePlatforms: gr };
    }
    const retireTokens = (0, config_1.retireTokens)(retirePlatforms, Object.fromEntries(Object.entries(byGenre).map(([g, e]) => [g, e.retirePlatforms])));
    const pick = (r, p) => ({
        divisor: r.retireDivisor ?? (0, config_1.defaultRetireParams)(p).divisor,
        floor: r.retireMin ?? (0, config_1.defaultRetireParams)(p).floor,
    });
    const retireTable = { shared: {}, byGenre: {} };
    for (const p of Object.keys(raw))
        retireTable.shared[p] = pick(raw[p], p);
    for (const [g, own] of Object.entries(overrides)) {
        retireTable.byGenre[g] = {};
        for (const p of Object.keys(raw))
            retireTable.byGenre[g][p] = pick(own[p] ?? raw[p], p);
    }
    return { limits, enforced, retirePlatforms, retireTokens, retireTable, byGenre };
}
// One platform's effective HOURLY rule, plus whether it's actually enforced.
// Used by the click endpoints before recording a click. Deliberately does NOT
// consult the master switch — that one only governs retirement.
async function getEffectivePlatformLimit(platform, genre) {
    const rule = await getPlatformLimit(platform, genre);
    const enforced = rule.enabled !== false;
    return { ...rule, limit: enforced ? rule.limit : 0, enforced };
}
// Save one platform's quota + wait window. Its two switches are left untouched
// (use setPlatformEnabled / setPlatformRetireEnabled for those).
async function setPlatformLimit(platform, limit, windowMs, genre) {
    // The table behind these cached reads is about to change; the next
    // reader rebuilds rather than being served last minute's answer.
    (0, poolCache_1.invalidate)('platformLimits');
    await ensurePlatformLimitTable();
    const lim = Math.trunc(Number(limit));
    const win = Math.max(1000, Math.trunc(Number(windowMs)));
    if (genre) {
        // The genre's own rule: starts from what it uses now, then changes these two.
        const cur = await getPlatformLimit(platform, genre);
        await saveGenreRule(genre, platform, {
            ...cur,
            limit: Number.isFinite(lim) ? lim : config_1.DEFAULT_PLATFORM_LIMIT.limit,
            windowMs: win,
        });
        return;
    }
    await exports.pool.query(`INSERT INTO platform_limit
       (platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (platform) DO UPDATE SET
       hourly_limit = EXCLUDED.hourly_limit,
       window_ms    = EXCLUDED.window_ms,
       updated_at   = now()`, [
        platform,
        Number.isFinite(lim) ? lim : config_1.DEFAULT_PLATFORM_LIMIT.limit,
        win,
        config_1.DEFAULT_PLATFORM_LIMIT.enabled,
        config_1.DEFAULT_PLATFORM_LIMIT.retireEnabled,
        config_1.DEFAULT_PLATFORM_LIMIT.harvestEnabled,
    ]);
}
// Flip ONE of a platform's two switches, independently of the others and of the
// other switch. Inserts the platform's default rule first if it has never been
// saved, so a flag can be flipped before any limit is chosen.
async function saveGenreRule(genre, platform, r) {
    await exports.pool.query(`INSERT INTO platform_limit_genre
       (genre, platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (genre, platform) DO UPDATE SET
       hourly_limit = EXCLUDED.hourly_limit, window_ms = EXCLUDED.window_ms,
       enabled = EXCLUDED.enabled, retire_enabled = EXCLUDED.retire_enabled,
       harvest_enabled = EXCLUDED.harvest_enabled,
       retire_divisor = EXCLUDED.retire_divisor, retire_min = EXCLUDED.retire_min, updated_at = now()`, [genre, platform, r.limit, r.windowMs, r.enabled, r.retireEnabled, r.harvestEnabled, r.retireDivisor ?? null, r.retireMin ?? null]);
}
/**
 * Save a platform's retirement numbers (likes / divisor = users needed, never fewer than min).
 * For a genre: that genre's own; otherwise the shared ones every genre follows.
 */
async function setPlatformRetireParams(platform, divisor, min, genre) {
    await ensurePlatformLimitTable();
    (0, poolCache_1.invalidate)('platformLimits');
    (0, poolCache_1.invalidate)('retiringClickCounts');
    const p = (0, config_1.clampRetireParams)(divisor, min, (0, config_1.defaultRetireParams)(platform));
    if (genre) {
        const cur = await getPlatformLimit(platform, genre);
        await saveGenreRule(genre, platform, { ...cur, retireDivisor: p.divisor, retireMin: p.floor });
        return p;
    }
    await exports.pool.query(`INSERT INTO platform_limit
       (platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (platform) DO UPDATE SET
       retire_divisor = EXCLUDED.retire_divisor, retire_min = EXCLUDED.retire_min, updated_at = now()`, [
        platform,
        config_1.DEFAULT_PLATFORM_LIMIT.limit,
        config_1.DEFAULT_PLATFORM_LIMIT.windowMs,
        config_1.DEFAULT_PLATFORM_LIMIT.enabled,
        config_1.DEFAULT_PLATFORM_LIMIT.retireEnabled,
        config_1.DEFAULT_PLATFORM_LIMIT.harvestEnabled,
        p.divisor,
        p.floor,
    ]);
    return p;
}
async function setPlatformFlag(platform, column, value, genre) {
    await ensurePlatformLimitTable();
    (0, poolCache_1.invalidate)('platformLimits');
    if (genre) {
        const cur = await getPlatformLimit(platform, genre);
        await saveGenreRule(genre, platform, {
            ...cur,
            enabled: column === 'enabled' ? value : cur.enabled,
            retireEnabled: column === 'retire_enabled' ? value : cur.retireEnabled,
            harvestEnabled: column === 'harvest_enabled' ? value : cur.harvestEnabled,
        });
        return;
    }
    // `column` is a literal from the union above, never caller input.
    await exports.pool.query(`INSERT INTO platform_limit
       (platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (platform) DO UPDATE SET
       ${column}  = EXCLUDED.${column},
       updated_at = now()`, [
        platform,
        config_1.DEFAULT_PLATFORM_LIMIT.limit,
        config_1.DEFAULT_PLATFORM_LIMIT.windowMs,
        column === 'enabled' ? value : config_1.DEFAULT_PLATFORM_LIMIT.enabled,
        column === 'retire_enabled' ? value : config_1.DEFAULT_PLATFORM_LIMIT.retireEnabled,
        column === 'harvest_enabled' ? value : config_1.DEFAULT_PLATFORM_LIMIT.harvestEnabled,
    ]);
}
/** Turn one platform's HOURLY quota on/off. */
async function setPlatformEnabled(platform, enabled, genre) {
    await setPlatformFlag(platform, 'enabled', enabled, genre);
}
/** Turn one platform's LINK RETIREMENT on/off (still gated by the master switch). */
async function setPlatformRetireEnabled(platform, enabled, genre) {
    await setPlatformFlag(platform, 'retire_enabled', enabled, genre);
}
/** Turn one platform's AUTOMATIC CHANNEL EXTRACTION on/off. */
async function setPlatformHarvestEnabled(platform, enabled, genre) {
    await setPlatformFlag(platform, 'harvest_enabled', enabled, genre);
}
/**
 * The click platforms whose channels the automatic harvest may visit.
 *
 * Read on every harvest slice rather than cached: the switch has to take effect
 * on the next tick, not the next deploy.
 */
async function getHarvestPlatforms(genre) {
    const all = await getPlatformLimits(genre).catch(() => ({}));
    const out = new Set();
    for (const [p, rule] of Object.entries(all))
        if (rule.harvestEnabled !== false)
            out.add(p);
    return out;
}
// ── User profile / onboarding ────────────────────────────────────────────────
// NOTE: bank_account is sensitive PII. Lock down DB access and consider
// encrypting it at rest (see the app owner's security review).
let ensuredProfile = null;
function ensureUserProfileTable() {
    if (!ensuredProfile) {
        ensuredProfile = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS user_profile (
          user_id       TEXT PRIMARY KEY,
          name          TEXT NOT NULL,
          bank_account  TEXT NOT NULL,
          tiktok_url    TEXT,
          youtube_url   TEXT,
          instagram_url TEXT,
          created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Normalised copies of each profile link, used to enforce that no two
        -- users register the same account. NULL when the user left it blank.
        -- How to reach the person. One of the two is required (see hasContact):
        -- pay goes out by bank transfer, but every question about a payment, a
        -- block or a rejected link is asked over Telegram or a phone call, and
        -- an account with neither is one nobody can contact about their own
        -- money. Added after the fact, so existing rows have NULL and the
        -- dashboard asks them for it before they can work.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS phone    TEXT;
        -- Which bank the account number is at. A number alone is not a payment:
        -- the transfer needs the bank, and asking each worker on Telegram is how
        -- payday turned into a day of messages. Added after the fact, so existing
        -- rows have NULL and the dashboard asks them before they can work.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS bank_name TEXT;
        -- When the TikTok link last CHANGED to a different account. The comment
        -- checks read only links opened since then: the ones before were opened
        -- with the old account, whose comments the new one cannot have.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS tiktok_changed_at TIMESTAMPTZ;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS telegram TEXT;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS tiktok_url_norm    TEXT;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS youtube_url_norm   TEXT;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS instagram_url_norm TEXT;
      `)
            .then(async () => {
            // Unique indexes are the race-safe guarantee. They live in a separate
            // step because CREATE UNIQUE INDEX fails if pre-existing rows already
            // collide — in that case we fall back to the app-level check alone and
            // don't want the whole table-ensure to brick.
            for (const [col, idx] of [
                ['tiktok_url_norm', 'uq_profile_tiktok'],
                ['youtube_url_norm', 'uq_profile_youtube'],
                ['instagram_url_norm', 'uq_profile_instagram'],
            ]) {
                try {
                    await exports.pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${idx}
               ON user_profile (${col}) WHERE ${col} IS NOT NULL`);
                }
                catch {
                    /* pre-existing duplicates — app-level check still enforces it */
                }
            }
        })
            .then(() => undefined)
            .catch((e) => {
            ensuredProfile = null;
            throw e;
        });
    }
    return ensuredProfile;
}
/**
 * A phone number we could actually ring, or null.
 *
 * Kept deliberately loose: this is Ethiopia, where the same number is written
 * 0912345678, +251912345678 and 251912345678, and a form that rejects two of
 * those spellings is a form people give up on. Everything but the digits and a
 * leading + is dropped; anything under nine digits is not a number.
 */
function normalizePhone(raw) {
    const s = String(raw ?? '').trim();
    if (!s)
        return null;
    const plus = s.startsWith('+');
    const digits = s.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 15)
        return null;
    return (plus ? '+' : '') + digits;
}
/**
 * A Telegram username without the @, or null.
 *
 * Telegram's own rule: 5–32 characters, letters, digits and underscores. People
 * paste it as @name, as t.me/name and as a full https://t.me/name link, and all
 * three mean the same person.
 */
function normalizeTelegram(raw) {
    let s = String(raw ?? '').trim();
    if (!s)
        return null;
    s = s.replace(/^https?:\/\//i, '').replace(/^(www\.)?t(elegram)?\.me\//i, '');
    s = s.replace(/^@/, '').split(/[?#/]/)[0];
    return /^[A-Za-z0-9_]{5,32}$/.test(s) ? s : null;
}
/**
 * Can this person be reached at all?
 *
 * EITHER is enough, which is what was asked for: some of these workers have a
 * phone and no Telegram, some the other way round, and demanding both would
 * lock out people who can be contacted perfectly well.
 */
function hasContact(p) {
    return !!(p && ((p.phone ?? '').trim() || (p.telegram ?? '').trim()));
}
/**
 * Canonicalise a profile URL for uniqueness comparison: lowercased, without
 * protocol / leading "www." / query string / fragment / trailing slash. So
 * "https://www.tiktok.com/@You/?lang=en" and "tiktok.com/@you" collide.
 * Returns null for blank input.
 */
function normalizeProfileUrl(raw) {
    let s = String(raw ?? '').trim();
    if (!s)
        return null;
    s = s.toLowerCase();
    s = s.replace(/^https?:\/\//, '');
    s = s.replace(/^www\./, '');
    s = s.split(/[?#]/)[0];
    s = s.replace(/\/+$/, '');
    return s || null;
}
// Which of the given links are already registered by a *different* user.
// Returns the list of platform names that collide (empty = all clear).
async function findProfileLinkConflicts(userId, p) {
    await ensureUserProfileTable();
    const tk = normalizeProfileUrl(p.tiktok_url);
    const yt = normalizeProfileUrl(p.youtube_url);
    const ig = normalizeProfileUrl(p.instagram_url);
    const { rows } = await exports.pool.query(`SELECT
       EXISTS(SELECT 1 FROM user_profile WHERE user_id <> $1 AND tiktok_url_norm    = $2) AS tiktok,
       EXISTS(SELECT 1 FROM user_profile WHERE user_id <> $1 AND youtube_url_norm   = $3) AS youtube,
       EXISTS(SELECT 1 FROM user_profile WHERE user_id <> $1 AND instagram_url_norm = $4) AS instagram`, [userId, tk, yt, ig]);
    const r = rows[0];
    const out = [];
    if (r?.tiktok)
        out.push('TikTok');
    if (r?.youtube)
        out.push('YouTube');
    if (r?.instagram)
        out.push('Instagram');
    return out;
}
/**
 * Take a profile link off whoever else holds it, so an admin can reassign it.
 *
 * WHY THIS EXISTS RATHER THAN A SKIPPED CHECK. The uniqueness is not only an
 * app-level rule — there is a unique index on each *_url_norm column, because two
 * profiles pointing at one TikTok account would let the same comments verify both
 * of them. Ignoring the check would simply move the refusal from a readable 409
 * to a 23505 from Postgres.
 *
 * So the admin's edit does what the admin means by it: one account belongs to one
 * worker, the admin is saying which, and the previous holder loses the link. The
 * caller is told whose it was, because taking somebody's account off their profile
 * silently is not something that should be possible.
 *
 * Only the link is cleared — their name, bank details, contact and history stay.
 */
async function releaseProfileLink(platform, url, exceptUserId) {
    const norm = normalizeProfileUrl(url);
    if (!norm)
        return [];
    await ensureUserProfileTable();
    const col = `${platform}_url`;
    const { rows } = await exports.pool.query(`UPDATE user_profile
        SET ${col} = NULL, ${col}_norm = NULL, updated_at = now()
      WHERE user_id <> $1 AND ${col}_norm = $2
      RETURNING user_id, name`, [exceptUserId, norm]);
    return rows.map((r) => ({ userId: r.user_id, name: r.name }));
}
async function getUserProfile(userId) {
    await ensureUserProfileTable();
    const { rows } = await exports.pool.query(`SELECT name, bank_account, bank_name, tiktok_url, youtube_url, instagram_url, phone, telegram
     FROM user_profile WHERE user_id = $1`, [userId]);
    return rows[0] ?? null;
}
// Thrown when a profile link is already registered by another user. The route
// turns this into a friendly 409 instead of a generic 500.
class ProfileLinkConflictError extends Error {
    constructor(platforms) {
        super(`Profile link already in use: ${platforms.join(', ')}`);
        this.name = 'ProfileLinkConflictError';
        this.platforms = platforms;
    }
}
exports.ProfileLinkConflictError = ProfileLinkConflictError;
async function upsertUserProfile(userId, p) {
    await ensureUserProfileTable();
    const tkN = normalizeProfileUrl(p.tiktok_url);
    const ytN = normalizeProfileUrl(p.youtube_url);
    const igN = normalizeProfileUrl(p.instagram_url);
    try {
        await exports.pool.query(`INSERT INTO user_profile
         (user_id, name, bank_account, tiktok_url, youtube_url, instagram_url,
          phone, telegram,
          tiktok_url_norm, youtube_url_norm, instagram_url_norm, bank_name, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
       ON CONFLICT (user_id) DO UPDATE SET
         name               = EXCLUDED.name,
         bank_account       = EXCLUDED.bank_account,
         tiktok_url         = EXCLUDED.tiktok_url,
         youtube_url        = EXCLUDED.youtube_url,
         instagram_url      = EXCLUDED.instagram_url,
         -- COALESCE, not EXCLUDED: several callers write a profile without ever
         -- asking for these — the admin editor, the block remediation form —
         -- and a plain overwrite would silently wipe the contact details of
         -- everyone whose link an admin corrected.
         phone              = COALESCE(EXCLUDED.phone, user_profile.phone),
         telegram           = COALESCE(EXCLUDED.telegram, user_profile.telegram),
         bank_name          = COALESCE(EXCLUDED.bank_name, user_profile.bank_name),
         tiktok_url_norm    = EXCLUDED.tiktok_url_norm,
         youtube_url_norm   = EXCLUDED.youtube_url_norm,
         instagram_url_norm = EXCLUDED.instagram_url_norm,
         -- Only when the account itself changes: tidying the same link (a query
         -- string, the www.) is not a new account.
         tiktok_changed_at  = CASE
                                WHEN user_profile.tiktok_url_norm IS DISTINCT FROM EXCLUDED.tiktok_url_norm
                                THEN now()
                                ELSE user_profile.tiktok_changed_at
                              END,
         updated_at         = now()`, [userId, p.name, p.bank_account, p.tiktok_url, p.youtube_url, p.instagram_url,
            normalizePhone(p.phone), normalizeTelegram(p.telegram),
            tkN, ytN, igN, p.bank_name?.trim() || null]);
    }
    catch (e) {
        // Race-safety net: a concurrent registration slipped a duplicate past the
        // app-level check, so a unique index rejected it (Postgres 23505).
        const code = e?.code;
        const constraint = e?.constraint ?? '';
        if (code === '23505') {
            const platforms = [];
            if (constraint.includes('tiktok'))
                platforms.push('TikTok');
            else if (constraint.includes('youtube'))
                platforms.push('YouTube');
            else if (constraint.includes('instagram'))
                platforms.push('Instagram');
            throw new ProfileLinkConflictError(platforms.length ? platforms : ['a profile link']);
        }
        throw e;
    }
}
// A profile counts as "complete" once name + bank account are filled in.
/**
 * Does this person have to paste their TikTok link again?
 *
 * True only when they are otherwise FINISHED registering and the stored link
 * does not name an account — no @, a video URL, or a vm.tiktok.com short link
 * whose username is behind a redirect. Those cannot be repaired from here: the
 * account they point at is knowable only to the person holding the phone.
 *
 * Links that are merely untidy are not this. `tiktok.com/@you` and the app's
 * own `?_r=1&_t=…` share form both name the account perfectly well, so they are
 * canonicalised on save and their owners are never stopped — which is most
 * people. Asking 123 workers to resubmit a link that was already readable would
 * be a cost paid by them for a tidiness we could have applied ourselves.
 */
function needsTiktokProfileFix(p) {
    if (!p || !isProfileComplete(p))
        return false;
    return (0, config_1.isTiktokProfileMisformatted)(p.tiktok_url);
}
function isProfileComplete(p) {
    // TikTok is required; YouTube and Instagram are optional. A phone number or a
    // Telegram username is required — either one, not both.
    return (!!p &&
        p.name.trim().length > 0 &&
        p.bank_account.trim().length > 0 &&
        !!p.bank_name?.trim() &&
        !!p.tiktok_url?.trim() &&
        hasContact(p));
}
/**
 * Is this an EXISTING worker whose only gap is the bank name?
 *
 * The same reasoning as needsContactOnly: someone who registered before the
 * bank name was asked for is told what changed and given one field, not sent
 * through registration again.
 */
function needsBankNameOnly(p) {
    return (!!p &&
        p.name.trim().length > 0 &&
        p.bank_account.trim().length > 0 &&
        !p.bank_name?.trim() &&
        !!p.tiktok_url?.trim() &&
        hasContact(p));
}
/**
 * Is this an EXISTING user who only lacks a way to be contacted?
 *
 * The difference matters on screen. Somebody who has never registered is sent
 * to the form; somebody who registered months ago, has been working and is now
 * missing one new field should be told what changed and given a button — not
 * dropped into a form asking for their bank account again as though they were
 * new.
 */
function needsContactOnly(p) {
    return (!!p &&
        p.name.trim().length > 0 &&
        p.bank_account.trim().length > 0 &&
        !!p.tiktok_url?.trim() &&
        !hasContact(p));
}
function isBlockReason(v) {
    return v === 'bank' || v === 'tiktok' || v === 'forever';
}
// Canonicalise a bank account number for matching: strip whitespace, lowercase.
function normalizeBank(raw) {
    const s = String(raw ?? '').replace(/\s+/g, '').toLowerCase();
    return s || null;
}
let ensuredBlocked = null;
function ensureBlockedUserTable() {
    if (!ensuredBlocked) {
        ensuredBlocked = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS blocked_user (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT,
          email       TEXT,        -- lowercased sign-in email
          bank_norm   TEXT,        -- normalised bank account number
          tiktok_norm TEXT,        -- normalised TikTok profile link
          name        TEXT,
          reason      TEXT NOT NULL DEFAULT 'forever',  -- bank | tiktok | forever
          blocked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Was this block decided by the nightly comment-presence check rather
        -- than by a person? The reason says WHY; this says WHO, and the two are
        -- different questions — an automatic block is a machine's opinion and
        -- deserves a second look before it is treated as final.
        ALTER TABLE blocked_user ADD COLUMN IF NOT EXISTS auto BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE blocked_user ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT 'forever';
        CREATE INDEX IF NOT EXISTS idx_blocked_email  ON blocked_user (email)       WHERE email       IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_blocked_bank   ON blocked_user (bank_norm)   WHERE bank_norm   IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_blocked_tiktok ON blocked_user (tiktok_norm) WHERE tiktok_norm IS NOT NULL;
        -- Users the automatic check may never block.
        --
        -- IT USED TO FILL ITSELF. Every unblock added a row, on the reasoning that
        -- a machine must not overturn a person's decision — otherwise unblocking
        -- somebody the nightly check still disagrees with lasts until 17:10 and
        -- undoes itself.
        --
        -- That is no longer wanted, and the reasoning cut the wrong way in
        -- practice: it made an unblock permanent immunity. Six real workers ended
        -- up outside the rule for good, invisibly, and the only record of it was a
        -- check quietly returning false. An unblock now RE-ARMS the check — see
        -- unblockUser — so the next sweep or button press judges them again on
        -- what their links actually show.
        --
        -- Nothing writes to this table any more. It is read, and kept, so that a
        -- row inserted by hand still protects somebody permanently if that is ever
        -- wanted.
        CREATE TABLE IF NOT EXISTS auto_block_exempt (
          user_id     TEXT PRIMARY KEY,
          exempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredBlocked = null;
            throw e;
        });
    }
    return ensuredBlocked;
}
// Block a user with a reason. Only the identifiers relevant to the reason are
// stored (so the correctable reasons key on exactly the field the user must
// change): 'bank' → bank; 'tiktok' → TikTok; 'forever' → both. Email is always
// stored (that's how sign-in is blocked). Signs them out immediately.
/**
 * AUTO_BLOCKS_BEFORE_FOREVER (lib/config) AUTOMATIC BLOCKS, THEN FOREVER.
 *
 * An automatic block is a TikTok block, and a TikTok block can be cleared by the
 * person themselves by entering another TikTok link — which is how the same
 * workers were blocked and back at work eight times in a week. So every
 * automatic block is counted here, in a table an unblock never touches, and the
 * one after the third is permanent: reason 'forever', every identifier recorded,
 * nothing to fix on the paused screen.
 *
 * Counted from when this table first existed (2026-10-20), not from older
 * blocks: earlier ones were not recorded anywhere that survived an unblock, and
 * guessing at them from old messages would punish people for rules that were
 * not in force.
 */
// The number lives in lib/config, so the admin dashboard shows the same one.
const config_2 = require("./config");
Object.defineProperty(exports, "AUTO_BLOCKS_BEFORE_FOREVER", { enumerable: true, get: function () { return config_2.AUTO_BLOCKS_BEFORE_FOREVER; } });
let ensuredAutoBlockEvents = null;
function ensureAutoBlockEventTable() {
    ensuredAutoBlockEvents ?? (ensuredAutoBlockEvents = exports.pool.query(`
    CREATE TABLE IF NOT EXISTS auto_block_event (
      id         BIGSERIAL PRIMARY KEY,
      user_id    TEXT NOT NULL,
      reason     TEXT NOT NULL,
      blocked_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS auto_block_event_user_idx ON auto_block_event (user_id);
  `));
    return ensuredAutoBlockEvents;
}
/** How many automatic blocks each user has had (see AUTO_BLOCKS_BEFORE_FOREVER). */
async function getAutoBlockCounts() {
    await ensureAutoBlockEventTable();
    const { rows } = await exports.pool.query('SELECT user_id, count(*)::int AS n FROM auto_block_event GROUP BY user_id');
    return Object.fromEntries(rows.map((r) => [r.user_id, r.n]));
}
async function blockUser(userId, reason = 'forever', auto = false) {
    await ensureBlockedUserTable();
    // Never a machine's block on a test account, whichever path asked for it.
    if (auto && (await isTestUser(userId).catch(() => false)))
        return;
    if (auto) {
        await ensureAutoBlockEventTable();
        const { rows } = await exports.pool.query('SELECT count(*)::int AS n FROM auto_block_event WHERE user_id = $1', [userId]);
        // This is block number n+1. Past the allowance it is permanent.
        if ((rows[0]?.n ?? 0) >= config_2.AUTO_BLOCKS_BEFORE_FOREVER)
            reason = 'forever';
        await exports.pool.query('INSERT INTO auto_block_event (user_id, reason) VALUES ($1, $2)', [userId, reason]);
    }
    const [info, profile] = await Promise.all([
        getUserNameEmail(userId).catch(() => null),
        getUserProfile(userId).catch(() => null),
    ]);
    const email = (info?.email || '').trim().toLowerCase() || null;
    const bankAll = normalizeBank(profile?.bank_account);
    const tiktokAll = normalizeProfileUrl(profile?.tiktok_url);
    const name = (profile?.name || info?.name || '').trim() || null;
    const bank = reason === 'bank' || reason === 'forever' ? bankAll : null;
    const tiktok = reason === 'tiktok' || reason === 'forever' ? tiktokAll : null;
    // Idempotent: replace any prior block row for this user id.
    await exports.pool.query('DELETE FROM blocked_user WHERE user_id = $1', [userId]).catch(() => { });
    await exports.pool.query(`INSERT INTO blocked_user (user_id, email, bank_norm, tiktok_norm, name, reason, auto)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`, [userId, email, bank, tiktok, name, reason, auto]);
    // Sign them out now (any current web sessions).
    await exports.pool.query('DELETE FROM session WHERE "userId" = $1', [userId]).catch(() => { });
    // Revoke the native app token too, if any.
    await exports.pool.query('DELETE FROM app_token WHERE user_id = $1', [userId]).catch(() => { });
}
// Unblock a user: clear rows by their user id AND their current email (covers a
// row that was captured before a delete/re-register).
async function unblockUser(userId) {
    await ensureBlockedUserTable();
    const info = await getUserNameEmail(userId).catch(() => null);
    const email = (info?.email || '').trim().toLowerCase() || null;
    await exports.pool.query('DELETE FROM blocked_user WHERE user_id = $1 OR (email IS NOT NULL AND email = $2)', [userId, email]);
    // AND THE CHECK IS RE-ARMED. An unblock used to add an auto_block_exempt row,
    // which put the person outside the automatic rule for the rest of time. It now
    // removes one instead: unblocking says "let them work", not "never judge them
    // again", so the next check — nightly or pressed by hand — reaches its own
    // verdict on the links they have opened since.
    //
    // The consequence is deliberate and worth knowing: unblock somebody whose
    // comments still cannot be found and tonight's sweep will block them again.
    // That is the answer being asked for — the block message tells them to
    // register a different TikTok account, and until that changes nothing about
    // their situation has.
    await exports.pool.query('DELETE FROM auto_block_exempt WHERE user_id = $1', [userId]).catch(() => { });
}
/**
 * May the presence check block this user by itself?
 *
 * False when they are already blocked (re-blocking would only resend the same
 * message), or when a row has been put in auto_block_exempt by hand — which an
 * unblock no longer does. Errs to FALSE on
 * a database failure: not blocking someone who deserved it is a smaller mistake
 * than blocking someone who did not.
 */
async function canAutoBlock(userId) {
    const r = await autoBlockStatus(userId);
    return !r.blocked && !r.exempt;
}
/**
 * The two reasons an auto-block can be refused, told apart.
 *
 * canAutoBlock answers yes or no, which is all a sweep needs. An admin pressing
 * the button on one person needs to know WHICH — "already blocked" and "on the
 * exempt list" call for completely different next steps, and a message that
 * offers both leaves them no wiser. This came up on a real user: Faiz Seid abdu
 * has been exempt since September, and "already blocked, or exempt" read as
 * though the check had blocked him.
 */
/** Is this user one of the owner's test accounts (see isTestEmail)? Cached. */
function isTestUser(userId) {
    return (0, poolCache_1.cached)(`isTestUser:${userId}`, 5 * 60000, async () => {
        const info = await getUserNameEmail(userId).catch(() => null);
        return (0, config_1.isTestEmail)(info?.email);
    });
}
async function autoBlockStatus(userId) {
    await ensureBlockedUserTable();
    // A test account is exempt from every automatic block, whatever the table says.
    if (await isTestUser(userId).catch(() => false))
        return { blocked: false, exempt: true };
    const { rows } = await exports.pool.query(`SELECT EXISTS (SELECT 1 FROM blocked_user WHERE user_id = $1) AS blocked,
            EXISTS (SELECT 1 FROM auto_block_exempt WHERE user_id = $1) AS exempt`, [userId]);
    const r = rows[0];
    return { blocked: !!r?.blocked, exempt: !!r?.exempt };
}
// Remove the block row(s) for this email (used after successful self-remediation).
async function clearBlockByEmail(email) {
    const e = (email || '').trim().toLowerCase();
    if (!e)
        return;
    await ensureBlockedUserTable();
    await exports.pool.query('DELETE FROM blocked_user WHERE email = $1', [e]);
}
// The block on this sign-in email, or null. Includes the reason + the exact
// identifiers the user must change to self-unblock.
async function getBlockForEmail(email) {
    const e = (email || '').trim().toLowerCase();
    if (!e)
        return null;
    await ensureBlockedUserTable();
    const { rows } = await exports.pool.query(`SELECT user_id, reason, bank_norm, tiktok_norm, auto
     FROM blocked_user WHERE email = $1
     ORDER BY blocked_at DESC LIMIT 1`, [e]);
    const r = rows[0];
    if (!r)
        return null;
    return {
        userId: r.user_id,
        reason: isBlockReason(r.reason) ? r.reason : 'forever',
        bankNorm: r.bank_norm,
        tiktokNorm: r.tiktok_norm,
        auto: r.auto === true,
    };
}
// Is this sign-in email blocked? (thin boolean wrapper over getBlockForEmail)
async function isEmailBlocked(email) {
    return (await getBlockForEmail(email)) !== null;
}
// For registration: which of email / bank account / TikTok link are blocked.
// Returns human-readable labels (empty = all clear).
async function findBlockedRegistration(p) {
    await ensureBlockedUserTable();
    const email = (p.email || '').trim().toLowerCase() || null;
    const bank = normalizeBank(p.bank_account);
    const tiktok = normalizeProfileUrl(p.tiktok_url);
    const { rows } = await exports.pool.query(`SELECT
       EXISTS(SELECT 1 FROM blocked_user WHERE email       IS NOT NULL AND email       = $1) AS by_email,
       EXISTS(SELECT 1 FROM blocked_user WHERE bank_norm   IS NOT NULL AND bank_norm   = $2) AS by_bank,
       EXISTS(SELECT 1 FROM blocked_user WHERE tiktok_norm IS NOT NULL AND tiktok_norm = $3) AS by_tiktok`, [email, bank, tiktok]);
    const r = rows[0];
    const out = [];
    if (r?.by_email)
        out.push('email');
    if (r?.by_bank)
        out.push('bank account');
    if (r?.by_tiktok)
        out.push('TikTok link');
    return out;
}
// Every blocked sign-in email → its reason (for the admin list's blocked badge).
async function getBlockedByEmail() {
    await ensureBlockedUserTable();
    const { rows } = await exports.pool.query('SELECT email, reason, auto FROM blocked_user WHERE email IS NOT NULL');
    const out = new Map();
    for (const r of rows) {
        const e = (r.email || '').toLowerCase();
        if (e)
            out.set(e, { reason: isBlockReason(r.reason) ? r.reason : 'forever', auto: !!r.auto });
    }
    return out;
}
// ── Admin / reset / activity / commented submissions ─────────────────────────
let ensuredAdmin = null;
function ensureAdminTables() {
    if (!ensuredAdmin) {
        ensuredAdmin = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS app_state (
          id       INT PRIMARY KEY DEFAULT 1,
          reset_at TIMESTAMPTZ NOT NULL DEFAULT 'epoch',
          CHECK (id = 1)
        );
        INSERT INTO app_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
        -- Global on/off for the 150-birr video task (admin controlled).
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS video_task_enabled BOOLEAN NOT NULL DEFAULT true;
        -- Global on/off for the repost ("Repost & earn") task. Defaults ON so
        -- adding the column doesn't silently switch a running task off.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS promo_task_enabled BOOLEAN NOT NULL DEFAULT true;

        -- Per-product comment length band. Admin-editable; the generator asks for
        -- a spread of lengths inside it and anything outside is discarded.
        CREATE TABLE IF NOT EXISTS product_comment_setting (
          product    TEXT PRIMARY KEY,
          word_min   INT NOT NULL,
          word_max   INT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- SERVE WHAT MEASURABLY WORKED, instead of what was generated.
        --
        -- Normally a click is answered from the written bank: a product's set for
        -- the video's audience, chosen at random. With this on, the answer comes
        -- from the comments that have actually been landing — the top few of this
        -- product's own comments over a recent window, ranked by reach, by yield,
        -- or by both.
        --
        -- It is a different trade, and the page says so: the bank is written per
        -- AUDIENCE and this list is not, so turning it on buys measured
        -- performance at the cost of matching the comment to the video.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_count INT NOT NULL DEFAULT 20;
        -- links | ratio | balanced — the three orders the frequency modal offers.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_rank TEXT NOT NULL DEFAULT 'balanced';
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_days INT NOT NULL DEFAULT 30;
        -- Spellings of the product name to serve the top list under.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_aliases TEXT[] NOT NULL DEFAULT '{}';
        -- How a comment is written, per product. Defaults match what the
        -- generator did before these were settable, so an existing row keeps
        -- producing exactly what it produced yesterday.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS emoji BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS split_brand BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS quote_brand BOOLEAN NOT NULL DEFAULT true;
        -- The name written as part of the sentence, not as a brand (off = as before).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS in_sentence BOOLEAN NOT NULL DEFAULT false;
        -- Style switches written BOTH ways, about half the comments each
        -- (CommentStyle.mix): e.g. {splitBrand,quoteBrand}.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS style_mix TEXT[] NOT NULL DEFAULT '{}';
        -- A word range PER VOICE, {"tip": {"min": 5, "max": 10}}. A voice with no
        -- entry uses the product's own range (word_min / word_max).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS voice_bands JSONB NOT NULL DEFAULT '{}'::jsonb;
        -- The VOICE ORDER: ["question","tip",...]. Successive users of one link are
        -- served from successive voices in this list. Empty = no order (serve as before).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS voice_order JSONB NOT NULL DEFAULT '[]'::jsonb;
        -- First comment on a link quoted + split, later ones plain (CommentStyle.linkAware).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS link_aware BOOLEAN NOT NULL DEFAULT true;
        -- How personal comments sound: personal | balanced | impersonal (CommentStyle.personal).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS personal TEXT NOT NULL DEFAULT 'balanced';
        -- Question style vs plain statements. Defaults TRUE because that is what
        -- the generator was switched to; a row written before this column existed
        -- picks it up as well, which is intended - the two styles are a choice to
        -- try, not a migration to preserve.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS question BOOLEAN NOT NULL DEFAULT true;
        -- Which of the three pitches a comment makes. Replaces the question
        -- boolean above, which is left in place so a rollback still reads a
        -- sane value; the backfill below carries whatever it was set to.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS voice TEXT NOT NULL DEFAULT 'question';
        UPDATE product_comment_setting SET voice = CASE WHEN question THEN 'question' ELSE 'recommendation' END
         WHERE voice IS NULL OR voice NOT IN ('question','recommendation','informational','curious','story','tip','reaction','agree','skeptic');
        -- The system prompt, when an admin has edited it on the comments page.
        -- NULL means "build it from the settings", which is the normal case.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS prompt TEXT;
        -- JSON array of products whose comments feed the app's comment pool (admin
        -- controlled). NULL = default to all non-deactivated products.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS active_comment_products TEXT;
        -- JSON {recency,isVideo,hearts} for the posted-date cluster score, set
        -- from the Recluster modal. NULL = use the compiled defaults in config.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS date_weights TEXT;
        -- Word band for generated REPLY drafts. Separate from the per-product
        -- comment band: a reply answers a comment first and needs more room
        -- than a drive-by product mention.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS reply_word_min INT;
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS reply_word_max INT;
        -- LEGACY: the old global quota master switch. No longer read or written —
        -- enforcement is per platform (platform_limit.enabled / .retire_enabled).
        -- Kept so existing rows/deploys don't break; safe to drop manually.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS quota_enabled BOOLEAN NOT NULL DEFAULT false;

        -- Single-row store for globally-shared downloadable assets (the Android
        -- APK the admin uploads). Keyed so we can add more asset kinds later.
        CREATE TABLE IF NOT EXISTS app_asset (
          key          TEXT PRIMARY KEY,
          url          TEXT NOT NULL,
          filename     TEXT,
          size         BIGINT,
          version      TEXT,
          version_code INT,
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE app_asset ADD COLUMN IF NOT EXISTS version_code INT;

        -- Which app version each user is currently running (reported by the app).
        CREATE TABLE IF NOT EXISTS user_app (
          user_id      TEXT PRIMARY KEY,
          version_name TEXT,
          version_code INT,
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS user_login_day (
          user_id TEXT NOT NULL,
          day     DATE NOT NULL,
          PRIMARY KEY (user_id, day)
        );

        CREATE TABLE IF NOT EXISTS user_reset (
          user_id  TEXT PRIMARY KEY,
          reset_at TIMESTAMPTZ NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_product (
          user_id    TEXT PRIMARY KEY,
          product    TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS video_access (
          user_id      TEXT PRIMARY KEY,
          status       TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
          requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          decided_at   TIMESTAMPTZ
        );

        CREATE TABLE IF NOT EXISTS video_submission (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT NOT NULL,
          url         TEXT NOT NULL,
          filename    TEXT,
          size        BIGINT,
          paid        BOOLEAN NOT NULL DEFAULT false,
          uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE video_submission ADD COLUMN IF NOT EXISTS paid BOOLEAN NOT NULL DEFAULT false;
        -- Per-submission review: pending (awaiting admin) | approved | rejected.
        ALTER TABLE video_submission ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
        ALTER TABLE video_submission ADD COLUMN IF NOT EXISTS reject_reason TEXT;
        -- Backfill: anything already paid was implicitly accepted.
        UPDATE video_submission SET status = 'approved' WHERE paid = true AND status = 'pending';

        -- Mailbox task: an address a worker created on the company's own
        -- domain. Reviewed per submission, exactly like video_submission:
        -- pending (awaiting an admin checking it exists) | approved | rejected.
        CREATE TABLE IF NOT EXISTS account_submission (
          id            BIGSERIAL PRIMARY KEY,
          user_id       TEXT NOT NULL,
          email         TEXT NOT NULL,
          status        TEXT NOT NULL DEFAULT 'pending',
          reject_reason TEXT,
          paid          BOOLEAN NOT NULL DEFAULT false,
          submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          reviewed_at   TIMESTAMPTZ,
          reviewed_by   TEXT
        );
        -- One address, one payment. Without this two workers can submit the
        -- same address and both be paid for it, and the second submission is
        -- not work — it is a copy of someone else's.
        CREATE UNIQUE INDEX IF NOT EXISTS account_submission_email_key
          ON account_submission (lower(email));
        CREATE INDEX IF NOT EXISTS account_submission_user_idx
          ON account_submission (user_id, submitted_at DESC);

        CREATE TABLE IF NOT EXISTS admin_message (
          id             BIGSERIAL PRIMARY KEY,
          target_user_id TEXT,  -- NULL = broadcast to all users
          body           TEXT NOT NULL,
          created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS message_read (
          message_id BIGINT NOT NULL,
          user_id    TEXT NOT NULL,
          read_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (message_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS message_reply (
          id         BIGSERIAL PRIMARY KEY,
          message_id BIGINT NOT NULL,
          user_id    TEXT NOT NULL,
          body       TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        -- WHICH USER MESSAGES THE ADMIN HAS SEEN.
        --
        -- Per reply rather than one "last looked at" timestamp: a watermark
        -- marks everything read the moment the admin glances at the page, so a
        -- message they meant to come back to is gone. A row here is somebody
        -- deciding they are finished with that one.
        CREATE TABLE IF NOT EXISTS admin_reply_read (
          reply_id BIGINT PRIMARY KEY,
          read_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS commented_submission (
          id           BIGSERIAL PRIMARY KEY,
          user_id      TEXT NOT NULL,
          platform     TEXT NOT NULL,
          count        INT  NOT NULL,
          sample_url   TEXT,
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE commented_submission ADD COLUMN IF NOT EXISTS sample_url TEXT;

        CREATE TABLE IF NOT EXISTS comment_screenshot (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT NOT NULL,
          platform    TEXT NOT NULL,
          blob_url    TEXT NOT NULL,
          uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        -- When the admin approves/pays a user's comment earnings, we stamp the
        -- time here. Pending comment pay only counts comments after this stamp.
        CREATE TABLE IF NOT EXISTS comment_pay_marker (
          user_id TEXT PRIMARY KEY,
          paid_at TIMESTAMPTZ NOT NULL
        );

        -- Pay workflow: approved_at set when admin approves; when marked paid we
        -- record the amount + reset paid_ack so the user sees it once on next login.
        CREATE TABLE IF NOT EXISTS user_pay_status (
          user_id          TEXT PRIMARY KEY,
          approved_at      TIMESTAMPTZ,
          approved_amount  NUMERIC,      -- total birr snapshot at approval time
          last_paid_amount NUMERIC,
          last_paid_at     TIMESTAMPTZ,
          paid_ack         BOOLEAN NOT NULL DEFAULT false
        );
        -- Backfill the column for databases created before it existed.
        ALTER TABLE user_pay_status ADD COLUMN IF NOT EXISTS approved_amount NUMERIC;

        -- Long-lived per-user tokens for the native "Next bubble" Android app,
        -- minted after the user signs in with Google in the browser.
        CREATE TABLE IF NOT EXISTS app_token (
          token        TEXT PRIMARY KEY,
          user_id      TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_used_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS app_token_user_idx ON app_token (user_id);
        -- Video guides shown on the (public) /guide page. A list rather than a
        -- single asset: the guide covers several tasks, and each gets its own
        -- clip. The position column orders them; lang is a hint shown on the
        -- card, not a filter, so a clip is never hidden from someone who needs it.
        CREATE TABLE IF NOT EXISTS guide_video (
          id         SERIAL PRIMARY KEY,
          url        TEXT NOT NULL,
          filename   TEXT,
          size       BIGINT,
          title      TEXT NOT NULL DEFAULT '',
          note       TEXT NOT NULL DEFAULT '',
          lang       TEXT NOT NULL DEFAULT '',
          position   INT  NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS guide_video_pos_idx ON guide_video (position, id);
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredAdmin = null;
            throw e;
        });
    }
    return ensuredAdmin;
}
async function getResetAt() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT reset_at FROM app_state WHERE id = 1');
    return rows[0]?.reset_at ?? new Date(0);
}
// Global on/off for the 150-birr video task (admin controlled).
async function getVideoTaskEnabled() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT video_task_enabled FROM app_state WHERE id = 1');
    return rows[0]?.video_task_enabled ?? true;
}
async function setVideoTaskEnabled(enabled) {
    await ensureAdminTables();
    await exports.pool.query('UPDATE app_state SET video_task_enabled = $1 WHERE id = 1', [enabled]);
}
// Global on/off for the repost ("Repost & earn") task (admin controlled).
async function getPromoTaskEnabled() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT promo_task_enabled FROM app_state WHERE id = 1');
    return rows[0]?.promo_task_enabled ?? true;
}
async function setPromoTaskEnabled(enabled) {
    await ensureAdminTables();
    await exports.pool.query('UPDATE app_state SET promo_task_enabled = $1 WHERE id = 1', [enabled]);
}
/** Clamp an admin-supplied band to something a comment generator can satisfy. */
function normaliseWordBand(min, max, dflt) {
    // A blank field means "leave it alone", not 0 — Number('') is 0, which would
    // otherwise silently clamp an empty min box down to 1.
    const num = (v) => (v === '' || v == null ? NaN : Math.round(Number(v)));
    const lo = num(min);
    const hi = num(max);
    const okLo = Number.isFinite(lo) ? Math.min(Math.max(lo, 1), 60) : dflt.min;
    const okHi = Number.isFinite(hi) ? Math.min(Math.max(hi, 1), 60) : dflt.max;
    // A reversed band would reject every rewrite, so order it rather than error.
    return okLo <= okHi ? { min: okLo, max: okHi } : { min: okHi, max: okLo };
}
async function getProductWordBands() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT product, word_min, word_max FROM product_comment_setting');
    const out = {};
    for (const r of rows)
        out[r.product] = { min: r.word_min, max: r.word_max };
    return out;
}
async function getProductWordBand(product, dflt) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT word_min, word_max FROM product_comment_setting WHERE product = $1', [product]);
    const r = rows[0];
    return r ? { min: r.word_min, max: r.word_max } : dflt;
}
/** Band and writing style together — one row, one query, one round trip. */
/** The per-voice word ranges as stored, cleaned: known voices, sane numbers. */
function cleanVoiceBands(v) {
    const out = {};
    if (!v || typeof v !== 'object')
        return out;
    for (const voice of config_1.COMMENT_VOICES) {
        const b = v[voice];
        if (!b || typeof b !== 'object')
            continue;
        const lo = Number(b.min);
        const hi = Number(b.max);
        if (!Number.isFinite(lo) || !Number.isFinite(hi))
            continue;
        out[voice] = normaliseWordBand(lo, hi, { min: lo, max: hi });
    }
    return out;
}
/** The range for one voice: its own if the admin set one, else the product's. */
function bandForVoice(band, voiceBands, voice) {
    return voiceBands?.[voice] ?? band;
}
async function getProductCommentSettings(product, dflt) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT word_min, word_max, emoji, split_brand, quote_brand, voice, in_sentence, style_mix, link_aware, personal,
            top_enabled, top_count, top_rank, top_days, top_aliases, voice_bands
       FROM product_comment_setting WHERE product = $1`, [product]);
    const r = rows[0];
    if (!r)
        return { band: dflt, style: config_1.DEFAULT_COMMENT_STYLE, top: config_1.DEFAULT_TOP_LIST, voiceBands: {} };
    return {
        voiceBands: cleanVoiceBands(r.voice_bands),
        // clampTopList validates the stored rank, so an unknown string falls back
        // rather than being trusted into the type.
        top: (0, config_1.clampTopList)({
            enabled: r.top_enabled,
            count: r.top_count,
            rank: (0, config_1.isTopListRank)(r.top_rank) ? r.top_rank : undefined,
            days: r.top_days,
            aliases: r.top_aliases ?? [],
        }),
        band: { min: r.word_min, max: r.word_max },
        style: {
            emoji: r.emoji,
            splitBrand: r.split_brand,
            quoteBrand: r.quote_brand,
            voice: (0, config_1.isCommentVoice)(r.voice) ? r.voice : config_1.DEFAULT_COMMENT_STYLE.voice,
            inSentence: r.in_sentence === true,
            mix: (0, config_1.normaliseMix)(r.style_mix),
            linkAware: r.link_aware !== false,
            personal: (0, config_1.isPersonal)(r.personal) ? r.personal : 'balanced',
        },
    };
}
/** The admin's edited system prompt for this product, or null to use the built one. */
async function getProductPrompt(product) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT prompt FROM product_comment_setting WHERE product = $1', [product]);
    const p = rows[0]?.prompt;
    return p && p.trim() ? p : null;
}
/** Save an edited prompt, or clear it (null / blank) to go back to the built one. */
async function setProductPrompt(product, prompt) {
    await ensureAdminTables();
    const value = prompt && prompt.trim() ? prompt.trim() : null;
    await exports.pool.query(`INSERT INTO product_comment_setting (product, word_min, word_max, prompt, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (product) DO UPDATE SET prompt = EXCLUDED.prompt, updated_at = now()`, [product, config_1.COMMENT_WORD_MIN, config_1.COMMENT_WORD_MAX, value]);
}
async function setProductCommentStyle(product, style) {
    await ensureAdminTables();
    // The row may not exist yet — a product whose band was never touched still
    // needs somewhere to put the style, so this inserts the defaults alongside it.
    await exports.pool.query(`INSERT INTO product_comment_setting (product, word_min, word_max, emoji, split_brand, quote_brand, voice, in_sentence, style_mix, link_aware, personal, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
     ON CONFLICT (product) DO UPDATE SET
       emoji = EXCLUDED.emoji,
       split_brand = EXCLUDED.split_brand,
       quote_brand = EXCLUDED.quote_brand,
       voice = EXCLUDED.voice,
       in_sentence = EXCLUDED.in_sentence,
       style_mix = EXCLUDED.style_mix,
       link_aware = EXCLUDED.link_aware,
       personal = EXCLUDED.personal,
       updated_at = now()`, [product, config_1.COMMENT_WORD_MIN, config_1.COMMENT_WORD_MAX, style.emoji, style.splitBrand, style.quoteBrand,
        style.voice, style.inSentence === true, (0, config_1.normaliseMix)(style.mix), style.linkAware !== false,
        (0, config_1.isPersonal)(style.personal) ? style.personal : 'balanced']);
}
/** Save the "serve the top performers" setting, clamped. */
async function setProductTopList(product, v) {
    await ensureAdminTables();
    const cur = (await getProductCommentSettings(product, {
        min: config_1.COMMENT_WORD_MIN,
        max: config_1.COMMENT_WORD_MAX,
    }).catch(() => null))?.top ?? config_1.DEFAULT_TOP_LIST;
    const next = (0, config_1.clampTopList)({ ...cur, ...v });
    // An alias the matchers cannot read back as this product would make every
    // comment served under it invisible to the scan - refused, not stored.
    const bad = next.aliases.filter((a) => !(0, lookalike_1.aliasMatchesProduct)(a, product));
    if (bad.length) {
        throw new Error(`Not a spelling of ${product}: ${bad.join(', ')}. Use letters that look like ` +
            `"${product}" (Greek/Cyrillic lookalikes, capitals, spaces or hyphens are fine).`);
    }
    await exports.pool.query(`INSERT INTO product_comment_setting
       (product, word_min, word_max, top_enabled, top_count, top_rank, top_days, top_aliases, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (product) DO UPDATE SET
       top_enabled = EXCLUDED.top_enabled,
       top_count   = EXCLUDED.top_count,
       top_rank    = EXCLUDED.top_rank,
       top_days    = EXCLUDED.top_days,
       top_aliases = EXCLUDED.top_aliases,
       updated_at  = now()`, [product, config_1.COMMENT_WORD_MIN, config_1.COMMENT_WORD_MAX, next.enabled, next.count, next.rank, next.days,
        next.aliases]);
    // Saving is also the admin's "recompute": the list is cached for a couple of
    // minutes, and a save is exactly when they want to see today's numbers.
    (0, poolCache_1.invalidate)(`topComments:${product}`);
    return next;
}
/**
 * Set or clear per-voice word ranges. A voice mapped to a range is set; mapped to
 * null it is cleared (back to the product's range); a voice not mentioned is left
 * as it is.
 */
async function setProductVoiceBands(product, changes) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT voice_bands FROM product_comment_setting WHERE product = $1', [product]);
    const next = cleanVoiceBands(rows[0]?.voice_bands);
    for (const [voice, b] of Object.entries(changes)) {
        if (!(0, config_1.isCommentVoice)(voice))
            continue;
        if (b === null)
            delete next[voice];
        else
            next[voice] = normaliseWordBand(b.min, b.max, b);
    }
    await exports.pool.query(`INSERT INTO product_comment_setting (product, word_min, word_max, voice_bands, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, now())
     ON CONFLICT (product) DO UPDATE SET voice_bands = EXCLUDED.voice_bands, updated_at = now()`, [product, config_1.COMMENT_WORD_MIN, config_1.COMMENT_WORD_MAX, JSON.stringify(next)]);
    return next;
}
/** A stored voice order cleaned: known voices only, each once, in order. */
function cleanVoiceOrder(raw) {
    const out = [];
    if (Array.isArray(raw)) {
        for (const v of raw)
            if ((0, config_1.isCommentVoice)(v) && !out.includes(v))
                out.push(v);
    }
    return out;
}
/** The product's voice order; empty when none is set. */
async function getVoiceOrder(product) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT voice_order FROM product_comment_setting WHERE product = $1', [product]);
    return cleanVoiceOrder(rows[0]?.voice_order);
}
async function setVoiceOrder(product, order) {
    await ensureAdminTables();
    const next = cleanVoiceOrder(order);
    await exports.pool.query(`INSERT INTO product_comment_setting (product, word_min, word_max, voice_order, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, now())
     ON CONFLICT (product) DO UPDATE SET voice_order = EXCLUDED.voice_order, updated_at = now()`, [product, config_1.COMMENT_WORD_MIN, config_1.COMMENT_WORD_MAX, JSON.stringify(next)]);
    return next;
}
async function setProductWordBand(product, band) {
    await ensureAdminTables();
    await exports.pool.query(`INSERT INTO product_comment_setting (product, word_min, word_max, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (product) DO UPDATE SET
       word_min = EXCLUDED.word_min, word_max = EXCLUDED.word_max, updated_at = now()`, [product, band.min, band.max]);
}
// Products whose comments feed the app's comment pool. Defaults to every
// non-deactivated product when the admin hasn't chosen a subset.
async function getActiveCommentProducts() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT active_comment_products AS v FROM app_state WHERE id = 1');
    const raw = rows[0]?.v;
    if (raw) {
        try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
                const clean = arr.filter((x) => typeof x === 'string' && (0, config_1.isProduct)(x));
                // An explicitly-saved empty list is respected (no products active).
                return clean;
            }
        }
        catch {
            /* fall through to default */
        }
    }
    return config_1.PRODUCTS.filter((p) => !config_1.DEACTIVATED_PRODUCTS.includes(p));
}
async function setActiveCommentProducts(list) {
    await ensureAdminTables();
    const clean = Array.from(new Set(list.filter((p) => (0, config_1.isProduct)(p))));
    await exports.pool.query('UPDATE app_state SET active_comment_products = $1 WHERE id = 1', [JSON.stringify(clean)]);
}
/** Word band for reply drafts, falling back to the compiled defaults. */
async function getReplyWordBand(dflt) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT reply_word_min AS lo, reply_word_max AS hi FROM app_state WHERE id = 1');
    const r = rows[0];
    if (!r || r.lo == null || r.hi == null)
        return dflt;
    return { min: r.lo, max: r.hi };
}
/** Save the band, clamped and ordered. Returns what was stored. */
async function setReplyWordBand(min, max) {
    await ensureAdminTables();
    // Clamped: a 1-word reply cannot both answer a comment and name a product,
    // and past ~40 words it stops reading like a phone reply.
    const lo = Math.max(3, Math.min(40, Math.round(min)));
    const hi = Math.max(3, Math.min(40, Math.round(max)));
    const band = { min: Math.min(lo, hi), max: Math.max(lo, hi) };
    await exports.pool.query('UPDATE app_state SET reply_word_min = $1, reply_word_max = $2 WHERE id = 1', [
        band.min,
        band.max,
    ]);
    return band;
}
// ── Posted-date cluster weights ──────────────────────────────────────────────
// Stored rather than compiled in, because changing them is an operational
// decision the admin makes from the Recluster modal. Both the recluster button
// and every upload read these, so a later upload can't silently re-score the
// pool with different weights than the ones the admin last applied.
/** The saved posted-date weights, or the compiled defaults if none are saved. */
async function getDateWeights() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT date_weights AS v FROM app_state WHERE id = 1');
    const raw = rows[0]?.v;
    if (raw) {
        try {
            return (0, config_1.normalizeDateWeights)(JSON.parse(raw));
        }
        catch {
            /* unreadable JSON — fall through to the defaults */
        }
    }
    return { ...config_1.DEFAULT_DATE_WEIGHTS };
}
/** Saves weights, normalised to sum to 1. Returns what was actually stored. */
async function setDateWeights(w) {
    await ensureAdminTables();
    const clean = (0, config_1.normalizeDateWeights)(w);
    await exports.pool.query('UPDATE app_state SET date_weights = $1 WHERE id = 1', [JSON.stringify(clean)]);
    return clean;
}
async function getApk() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT url, filename, size::text AS size, version, version_code, updated_at::text AS updated_at
     FROM app_asset WHERE key = 'apk'`);
    const r = rows[0];
    if (!r)
        return null;
    return {
        url: r.url,
        filename: r.filename,
        size: r.size != null ? Number(r.size) : null,
        version: r.version,
        versionCode: r.version_code != null ? Number(r.version_code) : null,
        updated_at: r.updated_at,
    };
}
// Upsert the current APK. Returns the previous blob url (if any) so the caller
// can delete the superseded blob.
async function setApk(meta) {
    await ensureAdminTables();
    const prev = await exports.pool.query(`SELECT url FROM app_asset WHERE key = 'apk'`);
    await exports.pool.query(`INSERT INTO app_asset (key, url, filename, size, version, version_code, updated_at)
     VALUES ('apk', $1, $2, $3, $4, $5, now())
     ON CONFLICT (key) DO UPDATE
       SET url = EXCLUDED.url, filename = EXCLUDED.filename, size = EXCLUDED.size,
           version = EXCLUDED.version, version_code = EXCLUDED.version_code, updated_at = now()`, [meta.url, meta.filename ?? null, meta.size ?? null, meta.version ?? null, meta.versionCode ?? null]);
    const prevUrl = prev.rows[0]?.url ?? null;
    return { prevUrl: prevUrl && prevUrl !== meta.url ? prevUrl : null };
}
/** Every guide clip, in the order the guide page shows them. */
async function getGuideVideos() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT id, url, filename, size::int AS size, title, note, lang, position
       FROM guide_video ORDER BY position, id`);
    return rows;
}
/** Append a clip. New clips go last, so adding one never reorders the guide. */
async function addGuideVideo(v) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`INSERT INTO guide_video (url, filename, size, title, note, lang, position)
     VALUES ($1, $2, $3, $4, $5, $6,
             COALESCE((SELECT max(position) + 1 FROM guide_video), 0))
     RETURNING id, url, filename, size::int AS size, title, note, lang, position`, [
        v.url,
        v.filename ?? null,
        v.size ?? null,
        (v.title ?? '').slice(0, 200),
        (v.note ?? '').slice(0, 500),
        (v.lang ?? '').slice(0, 20),
    ]);
    return rows[0];
}
/** Edit a clip's text. Only the fields given are touched. */
async function updateGuideVideo(id, patch) {
    await ensureAdminTables();
    await exports.pool.query(`UPDATE guide_video
        SET title = COALESCE($2, title), note = COALESCE($3, note), lang = COALESCE($4, lang)
      WHERE id = $1`, [
        id,
        patch.title === undefined ? null : patch.title.slice(0, 200),
        patch.note === undefined ? null : patch.note.slice(0, 500),
        patch.lang === undefined ? null : patch.lang.slice(0, 20),
    ]);
}
/** Remove a clip. Returns its blob URL so the caller can delete the file too. */
async function deleteGuideVideo(id) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('DELETE FROM guide_video WHERE id = $1 RETURNING url', [id]);
    return rows[0]?.url ?? null;
}
/**
 * Move a clip one place up or down.
 *
 * Positions are rewritten from the resulting order rather than swapped, so a
 * list that arrived with duplicate or gapped positions (an interrupted write,
 * an old row) comes out clean instead of getting stuck.
 */
async function moveGuideVideo(id, dir) {
    await ensureAdminTables();
    const all = await getGuideVideos();
    const i = all.findIndex((v) => v.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= all.length)
        return;
    const order = all.map((v) => v.id);
    [order[i], order[j]] = [order[j], order[i]];
    await exports.pool.query(`UPDATE guide_video AS g SET position = x.pos
       FROM unnest($1::int[]) WITH ORDINALITY AS x(id, pos)
      WHERE g.id = x.id`, [order]);
}
// Record which app version a user is running (called from the app status ping).
async function recordAppVersion(userId, versionName, versionCode) {
    await ensureAdminTables();
    await exports.pool.query(`INSERT INTO user_app (user_id, version_name, version_code, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (user_id) DO UPDATE
       SET version_name = EXCLUDED.version_name, version_code = EXCLUDED.version_code, updated_at = now()`, [userId, versionName, versionCode]);
}
// Per-user app version (the versionName the app reports) for the admin dashboard.
async function getUserAppVersions() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT user_id, version_name, version_code FROM user_app`);
    const out = {};
    for (const r of rows)
        out[r.user_id] = { name: r.version_name, code: r.version_code != null ? Number(r.version_code) : null };
    return out;
}
// Remove the APK record. Returns its blob url so the caller can delete the blob.
async function deleteApk() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`DELETE FROM app_asset WHERE key = 'apk' RETURNING url`);
    return { url: rows[0]?.url ?? null };
}
// ── Native app tokens (Google-signed-in mobile bubble) ───────────────────────
async function createAppToken(userId) {
    await ensureAdminTables();
    const token = (0, crypto_1.randomBytes)(32).toString('hex');
    await exports.pool.query('INSERT INTO app_token (user_id, token) VALUES ($1, $2)', [userId, token]);
    return token;
}
// Resolve a bearer token to a user id (and bump last_used_at). Null if unknown.
async function getUserIdByAppToken(token) {
    if (!token)
        return null;
    await ensureAdminTables();
    const { rows } = await exports.pool.query('UPDATE app_token SET last_used_at = now() WHERE token = $1 RETURNING user_id', [token]);
    return rows[0]?.user_id ?? null;
}
// Basic identity for the app's "me" endpoint.
async function getUserNameEmail(userId) {
    const { rows } = await exports.pool.query('SELECT name, email FROM "user" WHERE id = $1', [userId]);
    const r = rows[0];
    return r ? { name: r.name ?? '', email: r.email } : null;
}
// ── AI-generated comments (per product) ──────────────────────────────────────
// The LLM-rewritten click-to-copy comments live here so every serverless
// instance shares one set and we regenerate at most once per refresh window.
// `locked_at` is a short-lived lease so only one request regenerates at a time.
let ensuredComments = null;
function ensureCommentsTable() {
    if (!ensuredComments) {
        ensuredComments = exports.pool
            .query(`
        -- Comments written for one PRODUCT and one AUDIENCE. Separate from
        -- generated_comments (which is keyed by product alone) so the live table
        -- keeps its primary key and older app builds keep working unchanged.
        CREATE TABLE IF NOT EXISTS category_comments (
          product      TEXT NOT NULL,
          category     TEXT NOT NULL,
          comments     JSONB NOT NULL DEFAULT '[]'::jsonb,
          generated_at TIMESTAMPTZ,
          locked_at    TIMESTAMPTZ,
          PRIMARY KEY (product, category)
        );
        -- The VOICES this set is built from, in the order they were added.
        --
        -- A set is a deliberate mix: generate on one voice, switch, add another.
        -- Without recording it, the nightly regeneration rebuilt the set from
        -- whatever single voice happened to be selected at the time, so every
        -- mix an admin built was flattened overnight and the work was lost.
        -- Empty means "whatever the product's current voice is", which is what
        -- every set did before this existed.
        ALTER TABLE category_comments
          ADD COLUMN IF NOT EXISTS voices JSONB NOT NULL DEFAULT '[]'::jsonb;
        -- The comments BY VOICE, as {"story": [...], "tip": [...]}. The comments
        -- column stays the flat list that is served (every voice's lines together,
        -- plus any older line written before voices were tracked); this says which
        -- voice each belongs to, so the page can show a tab per voice and a
        -- regeneration can replace one voice without touching the rest.
        ALTER TABLE category_comments
          ADD COLUMN IF NOT EXISTS by_voice JSONB NOT NULL DEFAULT '{}'::jsonb;
        CREATE TABLE IF NOT EXISTS generated_comments (
          product      TEXT PRIMARY KEY,
          comments     JSONB NOT NULL DEFAULT '[]'::jsonb,
          generated_at TIMESTAMPTZ,
          locked_at    TIMESTAMPTZ
        );
        -- An admin's own wording for one product's one audience prompt. When a
        -- row is here it is sent INSTEAD of the prompt built from the switches
        -- (lib/prompts fillEditedPrompt); no row means the built one.
        -- The admin's wording for one OPTION's piece of the prompt (Emoji, Name
        -- inside the sentence, each voice), per product. lib/prompts
        -- OPTION_PROMPT_KEYS. No row = the built wording.
        CREATE TABLE IF NOT EXISTS comment_option_prompt (
          product    TEXT NOT NULL,
          key        TEXT NOT NULL,
          text       TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (product, key)
        );
        CREATE TABLE IF NOT EXISTS comment_prompt_edit (
          product    TEXT NOT NULL,
          category   TEXT NOT NULL,
          prompt     TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (product, category)
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredComments = null;
            throw e;
        });
    }
    return ensuredComments;
}
/** The admin's wording for the options' prompt pieces, for one product. */
async function getOptionPrompts(product) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT key, text FROM comment_option_prompt WHERE product = $1', [product]);
    const out = {};
    for (const r of rows)
        out[r.key] = r.text;
    return out;
}
/** Save one option's wording, or (null) go back to the built one. '' is kept:
 *  it means "say nothing for this option". */
async function setOptionPrompt(product, key, text) {
    await ensureCommentsTable();
    if (text === null) {
        await exports.pool.query('DELETE FROM comment_option_prompt WHERE product = $1 AND key = $2', [product, key]);
        return;
    }
    await exports.pool.query(`INSERT INTO comment_option_prompt (product, key, text, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (product, key) DO UPDATE SET text = EXCLUDED.text, updated_at = now()`, [product, key, text]);
}
/** The admin's edited prompts for one product, by audience. */
async function getEditedPrompts(product) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT category, prompt, updated_at FROM comment_prompt_edit WHERE product = $1', [product]);
    const out = {};
    for (const r of rows)
        out[r.category] = { prompt: r.prompt, updatedAt: new Date(r.updated_at).toISOString() };
    return out;
}
/** The edited prompt for one product's one audience, or null for the built one. */
async function getEditedPrompt(product, category) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT prompt FROM comment_prompt_edit WHERE product = $1 AND category = $2', [product, category]);
    const p = rows[0]?.prompt;
    return p && p.trim() ? p : null;
}
/** Save an edited prompt, or clear it (null / blank) to go back to the built one. */
async function setEditedPrompt(product, category, prompt) {
    await ensureCommentsTable();
    if (!prompt || !prompt.trim()) {
        await exports.pool.query('DELETE FROM comment_prompt_edit WHERE product = $1 AND category = $2', [product, category]);
        return;
    }
    await exports.pool.query(`INSERT INTO comment_prompt_edit (product, category, prompt, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (product, category) DO UPDATE SET prompt = EXCLUDED.prompt, updated_at = now()`, [product, category, prompt]);
}
/** Products with at least one comment written in their bank, any audience. */
async function productsWithComments() {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query(`SELECT DISTINCT product FROM category_comments
      WHERE jsonb_typeof(comments) = 'array' AND jsonb_array_length(comments) > 0`);
    return new Set(rows.map((r) => r.product));
}
/** by_voice as stored, cleaned: known voices only, strings only. */
function cleanByVoice(v) {
    const out = {};
    if (!v || typeof v !== 'object')
        return out;
    for (const voice of config_1.COMMENT_VOICES) {
        const list = v[voice];
        if (Array.isArray(list))
            out[voice] = list.map(String);
    }
    return out;
}
/** A comment's identity for de-duplication: letters and digits, any case. */
function commentKey(t) {
    const k = t.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
    return k || t.toLowerCase().trim();
}
async function getCategoryComments(product, category) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT comments, generated_at, voices, by_voice FROM category_comments WHERE product = $1 AND category = $2', [product, category]);
    const r = rows[0];
    if (!r)
        return null;
    return {
        comments: Array.isArray(r.comments) ? r.comments : [],
        byVoice: cleanByVoice(r.by_voice),
        generated_at: r.generated_at,
        // Only voices we still recognise: a voice removed from the product would
        // otherwise sit in the recipe forever and fail every regeneration.
        voices: (Array.isArray(r.voices) ? r.voices : []).map(String).filter(config_1.isCommentVoice),
    };
}
async function saveCategoryComments(product, category, comments, 
// The voices the set is now built from. Omitted leaves the recorded mix
// alone, so a caller that only edits the text cannot erase the recipe.
voices) {
    await ensureCommentsTable();
    const clean = voices === undefined ? null : voices.filter(config_1.isCommentVoice);
    await exports.pool.query(`INSERT INTO category_comments (product, category, comments, voices, generated_at)
     VALUES ($1, $2, $3::jsonb, COALESCE($4::jsonb, '[]'::jsonb), now())
     ON CONFLICT (product, category) DO UPDATE SET
       comments = EXCLUDED.comments,
       voices = COALESCE($4::jsonb, category_comments.voices),
       generated_at = now(), locked_at = NULL`, [product, category, JSON.stringify(comments), clean === null ? null : JSON.stringify(clean)]);
}
/**
 * Write one VOICE's comments into a set, and keep the flat served list in step.
 *
 * replace (default): this voice's tab becomes exactly `lines`; the other voices
 *   are untouched. This is what Generate and the daily plan do, one voice at a time.
 * append: `lines` are added to the voice's tab (the "+ Add a batch" button).
 *
 * A line already present under ANOTHER voice is dropped rather than stored twice.
 * Lines that predate voice tracking (in the flat list, in no voice) are kept until
 * pruneUntagged is set - the last step of a complete generation - so a half-done
 * pass never shrinks what people are being served.
 *
 * Locked row, one transaction: the daily plan and an admin pressing Generate can
 * land on the same set at once.
 */
async function saveVoiceBatch(product, category, voice, lines, opts = {}) {
    if (!(0, config_1.isCommentVoice)(voice))
        throw new Error(`Unknown voice: ${voice}`);
    await ensureCommentsTable();
    const client = await exports.pool.connect();
    try {
        await client.query('BEGIN');
        await client.query('INSERT INTO category_comments (product, category) VALUES ($1, $2) ON CONFLICT DO NOTHING', [product, category]);
        const { rows } = await client.query('SELECT comments, by_voice FROM category_comments WHERE product = $1 AND category = $2 FOR UPDATE', [product, category]);
        const flat = Array.isArray(rows[0]?.comments) ? rows[0].comments.map(String) : [];
        const byVoice = cleanByVoice(rows[0]?.by_voice);
        const tagged = new Set(Object.values(byVoice).flat());
        let untagged = flat.filter((c) => !tagged.has(c));
        const mine = opts.mode === 'append' ? byVoice[voice] ?? [] : [];
        const seen = new Set();
        for (const v of config_1.COMMENT_VOICES)
            if (v !== voice)
                for (const c of byVoice[v] ?? [])
                    seen.add(commentKey(c));
        if (!opts.pruneUntagged)
            for (const c of untagged)
                seen.add(commentKey(c));
        for (const c of mine)
            seen.add(commentKey(c));
        const added = [];
        for (const l of lines) {
            const k = commentKey(l);
            if (!k || seen.has(k))
                continue;
            seen.add(k);
            added.push(l);
        }
        byVoice[voice] = [...mine, ...added];
        if (opts.pruneUntagged)
            untagged = [];
        const next = [...untagged, ...config_1.COMMENT_VOICES.flatMap((v) => byVoice[v] ?? [])];
        const voices = config_1.COMMENT_VOICES.filter((v) => (byVoice[v]?.length ?? 0) > 0);
        await client.query(`UPDATE category_comments
          SET comments = $3::jsonb, by_voice = $4::jsonb, voices = $5::jsonb,
              generated_at = now(), locked_at = NULL
        WHERE product = $1 AND category = $2`, [product, category, JSON.stringify(next), JSON.stringify(byVoice), JSON.stringify(voices)]);
        await client.query('COMMIT');
        return { added: added.length, total: next.length };
    }
    catch (e) {
        await client.query('ROLLBACK').catch(() => { });
        throw e;
    }
    finally {
        client.release();
    }
}
/** Drop the lines that belong to no voice (written before voices were tracked). */
async function pruneUntaggedComments(product, category) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT comments, by_voice FROM category_comments WHERE product = $1 AND category = $2', [product, category]);
    if (!rows[0])
        return 0;
    const flat = Array.isArray(rows[0].comments) ? rows[0].comments.map(String) : [];
    const byVoice = cleanByVoice(rows[0].by_voice);
    const tagged = config_1.COMMENT_VOICES.flatMap((v) => byVoice[v] ?? []);
    // Nothing tagged yet: pruning would empty the set.
    if (tagged.length === 0)
        return 0;
    const taggedSet = new Set(tagged);
    const removed = flat.filter((c) => !taggedSet.has(c)).length;
    if (removed === 0)
        return 0;
    await exports.pool.query('UPDATE category_comments SET comments = $3::jsonb WHERE product = $1 AND category = $2', [
        product,
        category,
        JSON.stringify(tagged),
    ]);
    return removed;
}
/**
 * Add a voice to a set's recorded mix, keeping the order it was added in.
 *
 * Separate from saving the comments because appending a batch does both and
 * they fail independently: a batch that generated but whose voice was not
 * recorded would be rebuilt without that voice the next night.
 */
async function addCategoryVoice(product, category, voice) {
    if (!(0, config_1.isCommentVoice)(voice))
        return [];
    await ensureCommentsTable();
    const { rows } = await exports.pool.query(`UPDATE category_comments
        SET voices = CASE
              WHEN voices @> $3::jsonb THEN voices
              ELSE voices || $3::jsonb
            END
      WHERE product = $1 AND category = $2
      RETURNING voices`, [product, category, JSON.stringify([voice])]);
    return (rows[0]?.voices ?? []).map(String).filter(config_1.isCommentVoice);
}
/** Replace a set's recorded mix outright (the admin editing the recipe). */
async function setCategoryVoices(product, category, voices) {
    await ensureCommentsTable();
    const clean = Array.from(new Set(voices.filter(config_1.isCommentVoice)));
    await exports.pool.query(`INSERT INTO category_comments (product, category, voices)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (product, category) DO UPDATE SET voices = EXCLUDED.voices`, [product, category, JSON.stringify(clean)]);
    return clean;
}
/** Lease-based lock, so two requests can't regenerate the same pair at once. */
async function acquireCategoryLock(product, category, leaseMs) {
    await ensureCommentsTable();
    const { rowCount } = await exports.pool.query(`INSERT INTO category_comments (product, category, locked_at)
     VALUES ($1, $2, now())
     ON CONFLICT (product, category) DO UPDATE SET locked_at = now()
     WHERE category_comments.locked_at IS NULL
        OR category_comments.locked_at < now() - ($3::int || ' milliseconds')::interval`, [product, category, leaseMs]);
    return (rowCount ?? 0) > 0;
}
async function releaseCategoryLock(product, category) {
    await ensureCommentsTable();
    await exports.pool
        .query('UPDATE category_comments SET locked_at = NULL WHERE product = $1 AND category = $2', [
        product,
        category,
    ])
        .catch(() => { });
}
async function getGeneratedComments(product) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT comments, generated_at FROM generated_comments WHERE product = $1', [product]);
    const r = rows[0];
    if (!r)
        return null;
    return { comments: Array.isArray(r.comments) ? r.comments : [], generated_at: r.generated_at };
}
/**
 * How many comments each product holds, summed across its three audiences.
 *
 * The audience sets are the only comments there are, so this is the product's
 * whole stock. One query for the whole switcher rather than one per product:
 * the picker shows every product, and a count beside each is what makes it
 * obvious which ones have never been generated.
 */
async function getCommentSetSizes() {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query(`SELECT product, COALESCE(SUM(jsonb_array_length(comments)), 0)::int AS n
       FROM category_comments
      GROUP BY product`);
    const out = {};
    for (const r of rows)
        out[r.product] = r.n;
    return out;
}
// ── Dropping one comment an admin does not want ──────────────────────────────
// BY TEXT, not by position. The list on screen can be a regeneration behind the
// stored one, and deleting index 7 would then remove whatever happens to be
// seventh now — silently, and with nothing to point at afterwards. An exact
// string either matches the line that was on screen or matches nothing.
//
// generated_at is deliberately left alone. It drives the refresh schedule, and
// saveGeneratedComments resets it — so routing a delete through that would make
// removing one line look like a full regeneration and push the next one back.
/** Remove one comment from a product's set. Returns how many were removed. */
async function deleteGeneratedComment(product, text) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT comments FROM generated_comments WHERE product = $1', [product]);
    const before = Array.isArray(rows[0]?.comments) ? rows[0].comments : [];
    const after = before.filter((c) => String(c) !== text);
    if (after.length === before.length)
        return 0;
    await exports.pool.query('UPDATE generated_comments SET comments = $2::jsonb WHERE product = $1', [
        product,
        JSON.stringify(after),
    ]);
    return before.length - after.length;
}
/** Remove one comment from one audience's set. Returns how many were removed. */
async function deleteCategoryComment(product, category, text) {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query('SELECT comments, by_voice FROM category_comments WHERE product = $1 AND category = $2', [product, category]);
    const before = Array.isArray(rows[0]?.comments) ? rows[0].comments : [];
    const after = before.filter((c) => String(c) !== text);
    if (after.length === before.length)
        return 0;
    // Out of its voice's tab as well, or it would reappear in the flat list on the
    // next generation.
    const byVoice = cleanByVoice(rows[0]?.by_voice);
    for (const v of Object.keys(byVoice))
        byVoice[v] = byVoice[v].filter((c) => c !== text);
    await exports.pool.query('UPDATE category_comments SET comments = $3::jsonb, by_voice = $4::jsonb WHERE product = $1 AND category = $2', [product, category, JSON.stringify(after), JSON.stringify(byVoice)]);
    return before.length - after.length;
}
async function saveGeneratedComments(product, comments) {
    await ensureCommentsTable();
    await exports.pool.query(`INSERT INTO generated_comments (product, comments, generated_at, locked_at)
     VALUES ($1, $2::jsonb, now(), NULL)
     ON CONFLICT (product) DO UPDATE SET
       comments     = EXCLUDED.comments,
       generated_at = now(),
       locked_at    = NULL`, [product, JSON.stringify(comments)]);
}
/**
 * Try to take the regeneration lease for a product. Returns true only to the
 * ONE caller that wins it; concurrent callers get false and should serve the
 * cached comments instead. A stale lease (older than leaseMs) can be re-taken
 * so a crashed generation never blocks forever.
 */
async function acquireCommentLock(product, leaseMs) {
    await ensureCommentsTable();
    // Make sure a row exists so the UPDATE below can match it.
    await exports.pool.query(`INSERT INTO generated_comments (product) VALUES ($1)
     ON CONFLICT (product) DO NOTHING`, [product]);
    const { rows } = await exports.pool.query(`UPDATE generated_comments
        SET locked_at = now()
      WHERE product = $1
        AND (locked_at IS NULL OR locked_at < now() - ($2::text || ' milliseconds')::interval)
      RETURNING product`, [product, String(leaseMs)]);
    return rows.length > 0;
}
async function releaseCommentLock(product) {
    await ensureCommentsTable();
    await exports.pool.query('UPDATE generated_comments SET locked_at = NULL WHERE product = $1', [product]);
}
// Per-product freshness info for the admin dashboard.
async function getCommentGenStatus() {
    await ensureCommentsTable();
    const { rows } = await exports.pool.query(`SELECT product, jsonb_array_length(comments) AS count, generated_at
       FROM generated_comments`);
    const out = {};
    for (const r of rows) {
        out[r.product] = {
            count: Number(r.count) || 0,
            generated_at: r.generated_at ? new Date(r.generated_at).toISOString() : null,
        };
    }
    return out;
}
// ── Promo videos (admin uploads, users download + repost) ────────────────────
let ensuredPromo = null;
function ensurePromoTables() {
    if (!ensuredPromo) {
        ensuredPromo = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS promo_video (
          id         BIGSERIAL PRIMARY KEY,
          url        TEXT NOT NULL,
          filename   TEXT,
          size       BIGINT,
          tags       TEXT NOT NULL DEFAULT '',
          product    TEXT,
          active     BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE promo_video ADD COLUMN IF NOT EXISTS product TEXT;

        CREATE TABLE IF NOT EXISTS promo_title (
          id         BIGSERIAL PRIMARY KEY,
          video_id   BIGINT NOT NULL,
          title      TEXT NOT NULL,
          claimed_by TEXT,
          claimed_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS promo_title_video_idx ON promo_title (video_id);

        CREATE TABLE IF NOT EXISTS promo_download (
          id            BIGSERIAL PRIMARY KEY,
          user_id       TEXT NOT NULL,
          video_id      BIGINT NOT NULL,
          downloaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (user_id, video_id)
        );

        CREATE TABLE IF NOT EXISTS promo_link (
          id           BIGSERIAL PRIMARY KEY,
          user_id      TEXT NOT NULL,
          video_id     BIGINT,
          title_id     BIGINT,
          platform     TEXT NOT NULL,
          url          TEXT NOT NULL,
          paid         BOOLEAN NOT NULL DEFAULT false,
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS promo_link_user_idx ON promo_link (user_id);

        -- The dedicated account a user created to repost promos, per platform.
        -- Collected the first time they open the Repost & earn page.
        CREATE TABLE IF NOT EXISTS promo_account (
          user_id    TEXT NOT NULL,
          platform   TEXT NOT NULL,
          url        TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, platform)
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredPromo = null;
            throw e;
        });
    }
    return ensuredPromo;
}
// Admin: add a promo video for a product. Titles + tags are generated by the AI
// per product, so the admin only supplies the video + which product it promotes.
async function createPromoVideo(v) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query(`INSERT INTO promo_video (url, filename, size, product) VALUES ($1, $2, $3, $4) RETURNING id`, [v.url, v.filename, v.size, v.product]);
    return rows[0].id;
}
async function deletePromoVideo(id) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query('SELECT url FROM promo_video WHERE id = $1', [id]);
    const url = rows[0]?.url;
    if (url) {
        try {
            await (0, blob_1.del)(url);
        }
        catch {
            /* best effort */
        }
    }
    await exports.pool.query('DELETE FROM promo_title WHERE video_id = $1', [id]);
    await exports.pool.query('DELETE FROM promo_video WHERE id = $1', [id]);
}
async function setPromoActive(id, active) {
    await ensurePromoTables();
    await exports.pool.query('UPDATE promo_video SET active = $2 WHERE id = $1', [id, active]);
}
async function setPromoLinkPaid(id, paid) {
    await ensurePromoTables();
    await exports.pool.query('UPDATE promo_link SET paid = $2 WHERE id = $1', [id, paid]);
}
// User: active videos + this user's own download / link state.
async function getPromoVideosForUser(userId) {
    await ensurePromoTables();
    const [videos, downloads, links] = await Promise.all([
        exports.pool.query(`SELECT id, url, filename, size, product, created_at FROM promo_video WHERE active ORDER BY created_at DESC`),
        exports.pool.query(`SELECT video_id FROM promo_download WHERE user_id = $1`, [userId]),
        exports.pool.query(`SELECT id, video_id, title_id, platform, url, paid,
              to_char(submitted_at, 'YYYY-MM-DD"T"HH24:MI') AS submitted_at
         FROM promo_link WHERE user_id = $1 ORDER BY submitted_at DESC`, [userId]),
    ]);
    const downloaded = new Set(downloads.rows.map((r) => r.video_id));
    return videos.rows.map((v) => ({
        id: v.id,
        url: v.url,
        filename: v.filename,
        size: v.size != null ? Number(v.size) : null,
        product: v.product,
        created_at: new Date(v.created_at).toISOString(),
        downloaded: downloaded.has(v.id),
        myLinks: links.rows.filter((l) => l.video_id === v.id),
    }));
}
// The user's dedicated repost accounts, keyed by platform (empty = not set up).
async function getPromoAccounts(userId) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query('SELECT platform, url FROM promo_account WHERE user_id = $1', [userId]);
    const out = {};
    for (const r of rows)
        out[r.platform] = r.url;
    return out;
}
// Save/replace the dedicated account links the user entered (skips blanks).
async function savePromoAccounts(userId, accounts) {
    await requirePromoTaskOn();
    await ensurePromoTables();
    for (const a of accounts) {
        const url = a.url.trim();
        if (!url)
            continue;
        await exports.pool.query(`INSERT INTO promo_account (user_id, platform, url) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, platform) DO UPDATE SET url = EXCLUDED.url`, [userId, a.platform, url]);
    }
}
async function recordPromoDownload(userId, videoId) {
    await ensurePromoTables();
    await exports.pool.query(`INSERT INTO promo_download (user_id, video_id) VALUES ($1, $2)
     ON CONFLICT (user_id, video_id) DO NOTHING`, [userId, videoId]);
}
// How many links this user submitted for a platform TODAY (server day, UTC).
async function countPromoLinksToday(userId, platform) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query(`SELECT COUNT(*)::int AS n FROM promo_link
      WHERE user_id = $1 AND platform = $2 AND submitted_at >= date_trunc('day', now())`, [userId, platform]);
    return rows[0]?.n ?? 0;
}
/**
 * Refuse anything that would record repost work while the task is off.
 *
 * THE CHECK LIVES WITH THE WRITE, not only in the routes. Six routes carried a
 * copy of it, and a copy in six places is a hole waiting for the seventh — an
 * older app build, a new endpoint, a script. This is the one place the rows are
 * actually inserted, so nothing can get past it.
 *
 * Fail closed on purpose: if the flag cannot be read, the answer is no. A paused
 * task that accepts a submission during a database hiccup has to pay for it.
 */
async function requirePromoTaskOn() {
    const on = await getPromoTaskEnabled().catch(() => false);
    if (!on)
        throw new Error('The repost task is turned off');
}
async function submitPromoLink(userId, v) {
    await requirePromoTaskOn();
    await ensurePromoTables();
    await exports.pool.query(`INSERT INTO promo_link (user_id, video_id, title_id, platform, url)
     VALUES ($1, $2, $3, $4, $5)`, [userId, v.videoId, v.titleId, v.platform, v.url]);
}
async function getUserPromoLinkCount(userId) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query('SELECT COUNT(*)::int AS n FROM promo_link WHERE user_id = $1', [userId]);
    return rows[0]?.n ?? 0;
}
async function getPromoAdminData() {
    await ensurePromoTables();
    const [videos, links, users] = await Promise.all([
        exports.pool.query(`SELECT id, url, filename, size, product, active, created_at FROM promo_video ORDER BY created_at DESC`),
        exports.pool.query(`SELECT id, user_id, video_id, title_id, platform, url, paid,
              to_char(submitted_at, 'YYYY-MM-DD"T"HH24:MI') AS submitted_at
         FROM promo_link ORDER BY submitted_at DESC`),
        exports.pool.query(`SELECT id, name, email FROM "user"`),
    ]);
    const nameOf = new Map(users.rows.map((u) => [u.id, u.name || u.email]));
    return videos.rows.map((v) => ({
        id: v.id,
        url: v.url,
        filename: v.filename,
        size: v.size != null ? Number(v.size) : null,
        product: v.product,
        active: v.active,
        created_at: new Date(v.created_at).toISOString(),
        links: links.rows
            .filter((l) => l.video_id === v.id)
            .map((l) => ({ ...l, userId: l.user_id, userName: nameOf.get(l.user_id) ?? l.user_id })),
    }));
}
// ── AI-generated promo captions (titles + extra tags) per product ─────────────
let ensuredPromoGen = null;
function ensurePromoGenTable() {
    if (!ensuredPromoGen) {
        ensuredPromoGen = exports.pool
            .query(`
        CREATE TABLE IF NOT EXISTS generated_promo (
          product      TEXT PRIMARY KEY,
          titles       JSONB NOT NULL DEFAULT '[]'::jsonb,
          extra_tags   JSONB NOT NULL DEFAULT '[]'::jsonb,
          generated_at TIMESTAMPTZ,
          locked_at    TIMESTAMPTZ
        );
      `)
            .then(() => undefined)
            .catch((e) => {
            ensuredPromoGen = null;
            throw e;
        });
    }
    return ensuredPromoGen;
}
async function getGeneratedPromo(product) {
    await ensurePromoGenTable();
    const { rows } = await exports.pool.query('SELECT titles, extra_tags, generated_at FROM generated_promo WHERE product = $1', [product]);
    const r = rows[0];
    if (!r)
        return null;
    return {
        titles: Array.isArray(r.titles) ? r.titles : [],
        extraTags: Array.isArray(r.extra_tags) ? r.extra_tags : [],
        generated_at: r.generated_at,
    };
}
async function saveGeneratedPromo(product, titles, extraTags) {
    await ensurePromoGenTable();
    await exports.pool.query(`INSERT INTO generated_promo (product, titles, extra_tags, generated_at, locked_at)
     VALUES ($1, $2::jsonb, $3::jsonb, now(), NULL)
     ON CONFLICT (product) DO UPDATE SET
       titles = EXCLUDED.titles, extra_tags = EXCLUDED.extra_tags,
       generated_at = now(), locked_at = NULL`, [product, JSON.stringify(titles), JSON.stringify(extraTags)]);
}
async function acquirePromoLock(product, leaseMs) {
    await ensurePromoGenTable();
    await exports.pool.query(`INSERT INTO generated_promo (product) VALUES ($1) ON CONFLICT (product) DO NOTHING`, [product]);
    const { rows } = await exports.pool.query(`UPDATE generated_promo SET locked_at = now()
      WHERE product = $1
        AND (locked_at IS NULL OR locked_at < now() - ($2::text || ' milliseconds')::interval)
      RETURNING product`, [product, String(leaseMs)]);
    return rows.length > 0;
}
async function releasePromoLock(product) {
    await ensurePromoGenTable();
    await exports.pool.query('UPDATE generated_promo SET locked_at = NULL WHERE product = $1', [product]);
}
// ── Referrals ────────────────────────────────────────────────────────────────
//
// Every user has a referral username. Somebody who enters it while registering
// is attributed to them permanently, and 20% of that person's COMMENT pay is
// then owed to the referrer ON TOP of what the worker earns -- nothing is taken
// off the worker.
//
// Three facts are stored, and each answers a different question:
//
//   user_profile.referral_code   what to give out. One per user, unique.
//   referral                     who introduced whom. Written once, never
//                                updated: the whole arrangement is worthless if
//                                it can be changed after the work is done.
//   referral_pay_marker          when the REFERRER was last paid their
//                                commission. Separate from comment_pay_marker
//                                because paying the worker must not clear the
//                                referrer's balance, and paying the referrer
//                                must not clear the worker's.
//
// AND NOTHING DONE TO THE WORKER CLEARS IT EITHER. Having its own marker was
// not enough on its own: the commission window was also floored by the
// WORKER's user_reset row, so the admin's habit of marking somebody paid and
// then resetting them took the commission with it — owed to a third party who
// was never paid and never told. The window now moves for exactly one reason,
// which is the referrer being paid.
let ensuredReferral = null;
function ensureReferralTables() {
    if (!ensuredReferral) {
        ensuredReferral = ensureUserProfileTable()
            .then(() => exports.pool.query(`
        -- The shareable handle. On user_profile because it is an attribute of
        -- the person, and because everything that displays a user already
        -- reads this table.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS referral_code TEXT;

        -- Who introduced whom. user_id is the PRIMARY KEY, so a user has AT
        -- MOST ONE referrer, for ever: a second registration cannot re-point
        -- somebody's earnings at a different person.
        CREATE TABLE IF NOT EXISTS referral (
          user_id     TEXT PRIMARY KEY,
          referrer_id TEXT NOT NULL,
          -- The code as it was typed, kept verbatim. If a code is ever
          -- reassigned or a name is edited, this is the only record of what the
          -- person actually entered.
          code        TEXT NOT NULL,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          -- Nobody refers themselves. Enforced here as well as in the route:
          -- this is the cheapest fraud there is.
          CHECK (user_id <> referrer_id)
        );
        CREATE INDEX IF NOT EXISTS referral_referrer_idx ON referral (referrer_id);

        -- When each referrer was last paid their commission.
        CREATE TABLE IF NOT EXISTS referral_pay_marker (
          user_id TEXT PRIMARY KEY,
          paid_at TIMESTAMPTZ NOT NULL
        );
      `))
            .then(async () => {
            // A separate step, like the profile link indexes above it: CREATE
            // UNIQUE INDEX fails outright if existing rows already collide, and a
            // collision here must not brick every referral read.
            try {
                await exports.pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_profile_referral_code
               ON user_profile (referral_code) WHERE referral_code IS NOT NULL`);
            }
            catch {
                /* pre-existing duplicates - assignReferralCode still checks */
            }
        })
            .then(() => undefined)
            .catch((e) => {
            ensuredReferral = null;
            throw e;
        });
    }
    return ensuredReferral;
}
/**
 * Give this user a referral code if they have none, and return it.
 *
 * Idempotent: a user who already has one keeps it. That is the important half —
 * a code that changed would break every referral already made with it, and
 * people share these in screenshots and voice notes that are not recalled.
 *
 * Races are settled by the unique index rather than by checking first: two
 * requests can both read "abebek is free". On a collision it tries the next
 * candidate, and after enough tries falls back to a suffix nothing can collide
 * with.
 */
async function assignReferralCode(userId, name, email) {
    await ensureReferralTables();
    const existing = await exports.pool.query('SELECT referral_code FROM user_profile WHERE user_id = $1', [userId]);
    if (existing.rows.length === 0)
        return null; // no profile row yet
    if (existing.rows[0].referral_code)
        return existing.rows[0].referral_code;
    const base = (0, referrals_1.referralCodeFrom)(name, email);
    for (let n = 1; n <= 50; n++) {
        const code = (0, referrals_1.candidateCode)(base, n);
        try {
            const { rows } = await exports.pool.query(`UPDATE user_profile SET referral_code = $2
          WHERE user_id = $1 AND referral_code IS NULL
          RETURNING referral_code`, [userId, code]);
            // No row means somebody assigned one concurrently; read theirs.
            if (rows.length === 0) {
                const again = await exports.pool.query('SELECT referral_code FROM user_profile WHERE user_id = $1', [userId]);
                return again.rows[0]?.referral_code ?? null;
            }
            return rows[0].referral_code;
        }
        catch (e) {
            if (e?.code === '23505')
                continue; // taken, try next
            throw e;
        }
    }
    // Fifty names collided. Fall back to something that cannot: the user id is
    // unique by definition.
    const last = (0, referrals_1.candidateCode)(base, 1).slice(0, 8) + userId.replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase();
    const { rows } = await exports.pool.query(`UPDATE user_profile SET referral_code = $2
      WHERE user_id = $1 AND referral_code IS NULL
      RETURNING referral_code`, [userId, last]);
    return rows[0]?.referral_code ?? last;
}
/** Backfill: every user who has a profile but no code yet gets one. */
async function assignMissingReferralCodes() {
    await ensureReferralTables();
    const { rows } = await exports.pool.query(`SELECT p.user_id, p.name, u.email
       FROM user_profile p LEFT JOIN "user" u ON u.id = p.user_id
      WHERE p.referral_code IS NULL`);
    let n = 0;
    for (const r of rows) {
        const code = await assignReferralCode(r.user_id, r.name, r.email ?? '').catch(() => null);
        if (code)
            n++;
    }
    return n;
}
/** This user's own referral code, or null if they have no profile row yet. */
async function getUserReferralCode(userId) {
    await ensureReferralTables();
    const { rows } = await exports.pool.query('SELECT referral_code FROM user_profile WHERE user_id = $1', [userId]);
    return rows[0]?.referral_code ?? null;
}
/** The user who owns a referral code, or null. Case and punctuation-insensitive. */
async function findUserByReferralCode(raw) {
    const code = (0, referrals_1.normalizeReferralCode)(raw);
    if (!code)
        return null;
    await ensureReferralTables();
    const { rows } = await exports.pool.query('SELECT user_id FROM user_profile WHERE referral_code = $1', [code]);
    return rows[0]?.user_id ?? null;
}
/** Who referred this user, if anyone. */
async function getReferralOf(userId) {
    await ensureReferralTables();
    const { rows } = await exports.pool.query(`SELECT r.referrer_id, r.code, r.created_at, p.name
       FROM referral r LEFT JOIN user_profile p ON p.user_id = r.referrer_id
      WHERE r.user_id = $1`, [userId]);
    const r = rows[0];
    return r
        ? {
            referrerId: r.referrer_id,
            code: r.code,
            referrerName: r.name,
            createdAt: new Date(r.created_at).toISOString(),
        }
        : null;
}
/**
 * Attribute a new user to a referrer.
 *
 * ON CONFLICT DO NOTHING, not DO UPDATE: the row is written once. A user who
 * already has a referrer keeps them, whatever a later request says.
 */
async function recordReferral(userId, referrerId, code) {
    if (!userId || !referrerId || userId === referrerId)
        return false;
    await ensureReferralTables();
    const { rowCount } = await exports.pool.query(`INSERT INTO referral (user_id, referrer_id, code) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO NOTHING`, [userId, referrerId, (0, referrals_1.normalizeReferralCode)(code)]);
    return (rowCount ?? 0) > 0;
}
/**
 * What a referrer is owed, and from whom.
 *
 * THE TIME WINDOW IS THE WHOLE POINT, so it is worth being explicit. A comment
 * counts toward the current commission when it was submitted after all of:
 *
 *   the global reset          everybody's counters start there;
 *   the WORKER's own reset    an admin wiping a user's work wipes it for
 *                             everyone, or a reset would leave the referrer
 *                             being paid for work the worker no longer is;
 *   the REFERRER's last
 *   commission payout         which is what clears this balance.
 *
 * Note what is NOT in that list: the worker's own comment_pay_marker. Paying
 * the worker must not clear the referrer's commission -- they are two separate
 * debts for the same work, and the earlier draft of this had them sharing one
 * marker, which silently zeroed a referrer's balance every time one of their
 * people was paid.
 */
async function getReferralEarnings(userId) {
    await Promise.all([ensureReferralTables(), ensureAdminTables()]);
    const resetAt = await getResetAt();
    const [codeRes, membersRes] = await Promise.all([
        exports.pool.query('SELECT referral_code FROM user_profile WHERE user_id = $1', [userId]),
        exports.pool.query(`SELECT r.user_id,
              p.name,
              r.created_at,
              COALESCE(SUM(cs.count) FILTER (
                -- WHOSE PAYOUT CLOSES THIS WINDOW: the REFERRER'S, and nobody
                -- else's. referral_pay_marker is keyed on the referrer, so the
                -- commission is owed until the person it is owed TO is marked paid.
                --
                -- THE MEMBER'S OWN RESET USED TO BE IN HERE TOO (a join on
                -- user_reset.user_id = r.user_id) and it quietly cancelled other
                -- people's money. The admin routine is to mark a worker paid and
                -- then reset them, a minute apart; the reset moved this floor to
                -- now, and every comment that worker had ever made stopped earning
                -- their referrer anything. It had happened to seven pairs before it
                -- was found, one of them 10,638 comments: paying Sami Saeed wiped
                -- the commission owed to Faiz Seid abdu, who was never paid it and
                -- had done nothing but introduce him.
                --
                -- Nothing a MEMBER does or has done to them belongs in this floor.
                -- The work happened. The commission was earned when it happened, and
                -- it is a debt to a third party from that moment on.
                WHERE cs.submitted_at >= GREATEST(
                        $2::timestamptz,
                        COALESCE(rpm.paid_at, $2::timestamptz))
              ), 0) AS n,
              COALESCE(SUM(cs.count * ${(0, config_1.commentPayRateSql)('cs.platform')}) FILTER (
                WHERE cs.submitted_at >= GREATEST(
                        $2::timestamptz,
                        COALESCE(rpm.paid_at, $2::timestamptz))
              ), 0)::float8 AS pay,
              -- "in total", which is what the dashboard calls it: everything
              -- since the global reset, paid or not. Floored by the member's
              -- reset it was not a total of anything — a worker watched their
              -- own lifetime referral earnings fall because somebody else was
              -- reset.
              COALESCE(SUM(cs.count) FILTER (
                WHERE cs.submitted_at >= $2::timestamptz
              ), 0) AS lifetime,
              COALESCE(SUM(cs.count * ${(0, config_1.commentPayRateSql)('cs.platform')}) FILTER (
                WHERE cs.submitted_at >= $2::timestamptz
              ), 0)::float8 AS lifetime_pay
         FROM referral r
         LEFT JOIN user_profile p          ON p.user_id  = r.user_id
         LEFT JOIN commented_submission cs ON cs.user_id = r.user_id
         LEFT JOIN referral_pay_marker rpm ON rpm.user_id = r.referrer_id
        WHERE r.referrer_id = $1
        GROUP BY r.user_id, p.name, r.created_at
        ORDER BY r.created_at`, [userId, resetAt]),
    ]);
    const members = membersRes.rows.map((r) => ({
        userId: r.user_id,
        name: r.name,
        joinedAt: new Date(r.created_at).toISOString(),
        comments: Number(r.n ?? 0),
        lifetimeComments: Number(r.lifetime ?? 0),
        birr: Number(r.pay ?? 0) * config_1.REFERRAL_SHARE,
        lifetimeBirr: Number(r.lifetime_pay ?? 0) * config_1.REFERRAL_SHARE,
    }));
    const comments = members.reduce((a, m) => a + m.comments, 0);
    const lifetimeComments = members.reduce((a, m) => a + m.lifetimeComments, 0);
    return {
        code: codeRes.rows[0]?.referral_code ?? null,
        people: members.length,
        comments,
        birr: members.reduce((a, m) => a + m.birr, 0),
        lifetimeComments,
        lifetimeBirr: members.reduce((a, m) => a + m.lifetimeBirr, 0),
        members,
    };
}
/** The same, for every referrer at once — one pass, for the admin dashboard. */
async function getAllReferralEarnings() {
    var _a;
    await Promise.all([ensureReferralTables(), ensureAdminTables()]);
    const resetAt = await getResetAt();
    const { rows } = await exports.pool.query(`SELECT r.referrer_id,
            rp.referral_code AS referrer_code,
            r.user_id,
            p.name,
            r.created_at,
            -- The same two windows as getReferralEarnings, and they have to
            -- stay the same: this is what the admin approves a payment against,
            -- and that one is what the worker is shown. See the comments there.
            COALESCE(SUM(cs.count) FILTER (
              WHERE cs.submitted_at >= GREATEST(
                      $1::timestamptz,
                      COALESCE(rpm.paid_at, $1::timestamptz))
            ), 0) AS n,
            COALESCE(SUM(cs.count) FILTER (
              WHERE cs.submitted_at >= $1::timestamptz
            ), 0) AS lifetime,
            COALESCE(SUM(cs.count * ${(0, config_1.commentPayRateSql)('cs.platform')}) FILTER (
              WHERE cs.submitted_at >= GREATEST(
                      $1::timestamptz,
                      COALESCE(rpm.paid_at, $1::timestamptz))
            ), 0)::float8 AS pay,
            COALESCE(SUM(cs.count * ${(0, config_1.commentPayRateSql)('cs.platform')}) FILTER (
              WHERE cs.submitted_at >= $1::timestamptz
            ), 0)::float8 AS lifetime_pay
       FROM referral r
       LEFT JOIN user_profile p          ON p.user_id  = r.user_id
       LEFT JOIN user_profile rp         ON rp.user_id = r.referrer_id
       LEFT JOIN commented_submission cs ON cs.user_id = r.user_id
       LEFT JOIN referral_pay_marker rpm ON rpm.user_id = r.referrer_id
      GROUP BY r.referrer_id, rp.referral_code, r.user_id, p.name, r.created_at
      ORDER BY r.referrer_id, r.created_at`, [resetAt]);
    const out = {};
    for (const r of rows) {
        const e = (out[_a = r.referrer_id] ?? (out[_a] = {
            code: r.referrer_code,
            people: 0,
            comments: 0,
            birr: 0,
            lifetimeComments: 0,
            lifetimeBirr: 0,
            members: [],
        }));
        e.members.push({
            userId: r.user_id,
            name: r.name,
            joinedAt: new Date(r.created_at).toISOString(),
            comments: Number(r.n ?? 0),
            lifetimeComments: Number(r.lifetime ?? 0),
            birr: Number(r.pay ?? 0) * config_1.REFERRAL_SHARE,
            lifetimeBirr: Number(r.lifetime_pay ?? 0) * config_1.REFERRAL_SHARE,
        });
        e.people++;
        e.comments += Number(r.n ?? 0);
        e.lifetimeComments += Number(r.lifetime ?? 0);
        e.birr += Number(r.pay ?? 0) * config_1.REFERRAL_SHARE;
        e.lifetimeBirr += Number(r.lifetime_pay ?? 0) * config_1.REFERRAL_SHARE;
    }
    return out;
}
async function getUserPendingPayments(userId) {
    await Promise.all([ensureAdminTables(), ensurePromoTables()]);
    const resetAt = await getResetAt();
    const [commentedRes, videoRes, promoRes, accountRes, statusRes, referralRes] = await Promise.all([
        // Comment pay: counts comments after the effective reset AND after the last
        // time the admin marked this user's comment pay as paid.
        exports.pool.query(`SELECT COALESCE(SUM(cs.count), 0)::float8 AS n,
              COALESCE(SUM(cs.count * ${(0, config_1.commentPayRateSql)('cs.platform')}), 0)::float8 AS pay,
              COALESCE(SUM(cs.count) FILTER (WHERE cs.platform = 'reddit'), 0)::float8 AS reddit
         FROM commented_submission cs
         LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         LEFT JOIN comment_pay_marker cpm ON cpm.user_id = cs.user_id
        WHERE cs.user_id = $1
          AND cs.submitted_at >= GREATEST(
                $2::timestamptz,
                COALESCE(ur.reset_at, $2::timestamptz),
                COALESCE(cpm.paid_at, $2::timestamptz))`, [userId, resetAt]),
        // Video pay is owed only for APPROVED submissions not yet marked paid.
        exports.pool.query(`SELECT COUNT(*)::int AS n FROM video_submission WHERE user_id = $1 AND paid = false AND status = 'approved'`, [userId]),
        exports.pool.query(`SELECT COUNT(*)::int AS n FROM promo_link WHERE user_id = $1 AND paid = false`, [userId]),
        // Two counts from one table: validated-and-unpaid (owed) and awaiting
        // validation (shown, not owed).
        exports.pool.query(`SELECT
         COUNT(*) FILTER (WHERE status = 'approved' AND paid = false)::int AS ok,
         COUNT(*) FILTER (WHERE status = 'pending')::int                  AS waiting
       FROM account_submission WHERE user_id = $1`, [userId]),
        exports.pool.query(`SELECT approved_at, approved_amount FROM user_pay_status WHERE user_id = $1`, [userId]),
        // Commission on the comments of everybody this user referred. Its own
        // window -- see getReferralEarnings for why the worker's payout must not
        // clear it.
        getReferralEarnings(userId).catch(() => null),
    ]);
    const commentsCount = commentedRes.rows[0]?.n ?? 0;
    const videoCount = videoRes.rows[0]?.n ?? 0;
    const promoCount = promoRes.rows[0]?.n ?? 0;
    const accountCount = accountRes.rows[0]?.ok ?? 0;
    const awaitingCount = accountRes.rows[0]?.waiting ?? 0;
    const comments = {
        count: commentsCount,
        birr: commentedRes.rows[0]?.pay ?? 0,
        reddit: commentedRes.rows[0]?.reddit ?? 0,
    };
    const video = { count: videoCount, birr: videoCount * config_1.VIDEO_PAYMENT_BIRR };
    const promo = { count: promoCount, birr: promoCount * config_1.PROMO_PAY_BIRR };
    const accounts = { count: accountCount, birr: accountCount * config_1.ACCOUNT_PAY_BIRR };
    const referrals = {
        count: referralRes?.comments ?? 0,
        birr: referralRes?.birr ?? 0,
    };
    const accountsAwaiting = {
        count: awaitingCount,
        birr: awaitingCount * config_1.ACCOUNT_PAY_BIRR,
    };
    // MAILBOX MONEY IS NOT IN THE TOTAL, and neither is the awaiting kind.
    //
    // Email work is approved, paid and marked on the Email tasks page — one address
    // at a time, by whoever just checked it. Leaving it inside this total meant the
    // same money appeared in two places: the admin approves a balance on the user
    // card that silently includes mailboxes already settled elsewhere, and the two
    // screens disagree about what is owed. `accounts` is still reported, so the
    // card can SHOW it; it is simply not part of the sum anybody approves here.
    const total = comments.birr + video.birr + promo.birr + referrals.birr;
    // The approved amount is frozen when the admin approves; anything earned after
    // that is unapproved. total only grows while approved (a paid-mark clears it).
    const st = statusRes.rows[0];
    const approved = !!st?.approved_at;
    const approvedSnapshot = st?.approved_amount != null ? Number(st.approved_amount) : 0;
    const approvedBirr = approved ? Math.min(approvedSnapshot, total) : 0;
    const unapprovedBirr = Math.max(0, total - approvedBirr);
    return {
        comments,
        video,
        promo,
        accounts,
        referrals,
        accountsAwaiting,
        total,
        approved,
        // Everything awaiting validation is unapproved by definition, so it joins
        // the number the user is shown under that heading.
        approvedBirr,
        unapprovedBirr: unapprovedBirr + accountsAwaiting.birr,
    };
}
/**
 * Messages from users that nobody has marked as dealt with.
 *
 * Newest first, and capped: an inbox nobody has opened for a month is still a
 * popup somebody has to get past, and thirty is more than anyone will answer in
 * one sitting.
 */
async function getUnreadReplies(limit = 30) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT r.id, r.user_id, r.body, r.created_at::text AS created_at,
            m.body AS to_message,
            COALESCE(u.name, '')  AS user_name,
            COALESCE(u.email, '') AS user_email,
            p.phone, p.telegram
       FROM message_reply r
       LEFT JOIN admin_message m ON m.id = r.message_id
       LEFT JOIN "user" u        ON u.id = r.user_id
       LEFT JOIN user_profile p  ON p.user_id = r.user_id
      WHERE NOT EXISTS (SELECT 1 FROM admin_reply_read x WHERE x.reply_id = r.id)
      ORDER BY r.created_at DESC
      LIMIT $1`, [Math.min(200, Math.max(1, limit))]);
    return rows.map((r) => ({
        id: Number(r.id),
        userId: String(r.user_id),
        userName: String(r.user_name ?? ''),
        userEmail: String(r.user_email ?? ''),
        body: String(r.body ?? ''),
        createdAt: new Date(r.created_at).toISOString(),
        toMessage: r.to_message == null ? null : String(r.to_message),
        phone: r.phone ? String(r.phone) : null,
        telegram: r.telegram ? String(r.telegram) : null,
    }));
}
/** Mark messages as dealt with. Idempotent: pressing it twice is not an error. */
async function markRepliesRead(ids) {
    await ensureAdminTables();
    const clean = ids.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (!clean.length)
        return 0;
    const { rowCount } = await exports.pool.query(`INSERT INTO admin_reply_read (reply_id)
     SELECT unnest($1::bigint[]) ON CONFLICT (reply_id) DO NOTHING`, [clean]);
    return rowCount ?? 0;
}
const accountRow = (r) => ({
    id: Number(r.id),
    userId: String(r.user_id),
    email: String(r.email),
    status: String(r.status),
    rejectReason: r.reject_reason == null ? null : String(r.reject_reason),
    paid: r.paid === true,
    submittedAt: new Date(r.submitted_at).toISOString(),
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
});
/**
 * Record a mailbox a worker says they created.
 *
 * Returns why it was refused rather than throwing, because every refusal here
 * is something the worker needs told in words: the address is already claimed,
 * or it is not on the company domain.
 */
async function submitAccountEmail(userId, email) {
    await ensureAdminTables();
    const clean = String(email ?? '').trim().toLowerCase();
    if (!clean)
        return { ok: false, error: 'Enter the email address you created.' };
    try {
        const { rows } = await exports.pool.query(`INSERT INTO account_submission (user_id, email) VALUES ($1, $2)
       ON CONFLICT DO NOTHING
       RETURNING id, user_id, email, status, reject_reason, paid, submitted_at, reviewed_at`, [userId, clean]);
        if (rows.length === 0) {
            return { ok: false, error: 'That address has already been submitted.' };
        }
        return { ok: true, submission: accountRow(rows[0]) };
    }
    catch (e) {
        return { ok: false, error: String(e) };
    }
}
/** Everything one user has submitted, newest first. */
async function getUserAccountSubmissions(userId) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT id, user_id, email, status, reject_reason, paid, submitted_at, reviewed_at
       FROM account_submission WHERE user_id = $1 ORDER BY submitted_at DESC`, [userId]);
    return rows.map(accountRow);
}
/** The admin queue: submissions with the worker who made each one. */
async function getAccountSubmissions(opts) {
    await ensureAdminTables();
    const where = [];
    const args = [];
    if (opts.status && opts.status !== 'all') {
        args.push(opts.status);
        where.push(`a.status = $${args.length}`);
    }
    if (opts.q && opts.q.trim()) {
        args.push(`%${opts.q.trim().toLowerCase()}%`);
        where.push(`(lower(a.email) LIKE $${args.length} OR lower(u.name) LIKE $${args.length}` +
            ` OR lower(u.email) LIKE $${args.length}` +
            // Searchable by contact as well: an admin holding a phone number is
            // trying to find out whose submission it is.
            ` OR lower(COALESCE(p.phone, '')) LIKE $${args.length}` +
            ` OR lower(COALESCE(p.telegram, '')) LIKE $${args.length})`);
    }
    args.push(Math.min(1000, Math.max(1, opts.limit ?? 500)));
    const { rows } = await exports.pool.query(`SELECT a.id, a.user_id, a.email, a.status, a.reject_reason, a.paid,
            a.submitted_at, a.reviewed_at,
            COALESCE(u.name, '')  AS user_name,
            COALESCE(u.email, '') AS user_email,
            p.phone, p.telegram
       FROM account_submission a
       LEFT JOIN "user" u ON u.id = a.user_id
       LEFT JOIN user_profile p ON p.user_id = a.user_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY (a.status = 'pending') DESC, a.submitted_at DESC
      LIMIT $${args.length}`, args);
    return rows.map((r) => ({
        ...accountRow(r),
        userName: String(r.user_name ?? ''),
        userEmail: String(r.user_email ?? ''),
        phone: r.phone ? String(r.phone) : null,
        telegram: r.telegram ? String(r.telegram) : null,
    }));
}
/**
 * Approve or reject one submission.
 *
 * Only a PENDING submission may be reviewed. Re-reviewing an approved one would
 * either pay twice or claw back pay the worker has already been told they have,
 * and neither belongs behind a single button.
 */
async function reviewAccountSubmission(id, adminId, approve, reason) {
    await ensureAdminTables();
    const { rowCount } = await exports.pool.query(`UPDATE account_submission
        SET status = $2, reject_reason = $3, reviewed_at = now(), reviewed_by = $4
      WHERE id = $1 AND status = 'pending'`, [id, approve ? 'approved' : 'rejected', approve ? null : reason.trim() || null, adminId]);
    if (!rowCount)
        return { ok: false, error: 'That submission has already been reviewed.' };
    return { ok: true };
}
/**
 * Mark approved mailboxes as PAID, per submission or for one worker.
 *
 * EMAIL WORK IS PAID ON ITS OWN. Every other task settles through the user card:
 * approve the whole balance, then mark the whole balance paid. Mailboxes do not
 * fit that — they are checked one at a time on their own page, they are worth a
 * flat rate each, and the person paying them is usually looking at the address
 * they just validated, not at somebody's month.
 *
 * Nothing new is needed to keep the two apart: `paid` already lives on the
 * submission row, and the pending total only counts `status = 'approved' AND paid
 * = false`. So a row marked here leaves the main balance by itself — no second
 * ledger, no chance of paying it twice from two places.
 *
 * ONLY APPROVED ROWS. A pending mailbox is worth nothing until somebody has
 * confirmed it exists, and a rejected one is worth nothing at all; paying either
 * would be paying for work that was never accepted.
 */
async function markAccountSubmissionsPaid(v) {
    await ensureAdminTables();
    const ids = (v.ids ?? []).filter((n) => Number.isFinite(n) && n > 0);
    const userId = (v.userId ?? '').trim();
    if (ids.length === 0 && !userId)
        return { paid: 0, birr: 0 };
    // ONE BRANCH EACH, spelled out. The first version of this built a single
    // statement with `id = ANY($1) OR $2 IS NULL`, which reads as "these rows, or
    // this user's rows" and means "these rows, or EVERY row" the moment one
    // argument is absent. Marking every worker's mailboxes paid is not a thing to
    // leave to operator precedence.
    const { rowCount } = ids.length
        ? await exports.pool.query(`UPDATE account_submission SET paid = true
          WHERE status = 'approved' AND paid = false AND id = ANY($1::bigint[])`, [ids])
        : await exports.pool.query(`UPDATE account_submission SET paid = true
          WHERE status = 'approved' AND paid = false AND user_id = $1`, [userId]);
    const paid = rowCount ?? 0;
    return { paid, birr: paid * config_1.ACCOUNT_PAY_BIRR };
}
/** Undo a payment mark, for the one that was pressed by mistake. */
async function unmarkAccountSubmissionPaid(id) {
    await ensureAdminTables();
    const { rowCount } = await exports.pool.query(`UPDATE account_submission SET paid = false WHERE id = $1 AND paid = true`, [id]);
    return (rowCount ?? 0) > 0;
}
async function getAccountPayByUser() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT a.user_id,
            COALESCE(u.name, '')  AS name,
            COALESCE(u.email, '') AS email,
            p.phone, p.telegram,
            COUNT(*) FILTER (WHERE a.status = 'approved' AND NOT a.paid)::int AS owed,
            COUNT(*) FILTER (WHERE a.status = 'approved' AND a.paid)::int     AS paid_count,
            COUNT(*) FILTER (WHERE a.status = 'pending')::int                 AS pending_count
       FROM account_submission a
       LEFT JOIN "user" u ON u.id = a.user_id
       LEFT JOIN user_profile p ON p.user_id = a.user_id
      GROUP BY a.user_id, u.name, u.email, p.phone, p.telegram
     HAVING COUNT(*) FILTER (WHERE a.status = 'approved' AND NOT a.paid) > 0
         OR COUNT(*) FILTER (WHERE a.status = 'pending') > 0
      ORDER BY 6 DESC, 8 DESC`);
    return rows.map((r) => ({
        userId: r.user_id,
        name: r.name,
        email: r.email,
        phone: r.phone,
        telegram: r.telegram,
        owed: r.owed,
        owedBirr: r.owed * config_1.ACCOUNT_PAY_BIRR,
        paidCount: r.paid_count,
        pendingCount: r.pending_count,
    }));
}
/** How many mailboxes are waiting for someone to check them. */
async function countPendingAccountSubmissions() {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT COUNT(*)::int AS n FROM account_submission WHERE status = 'pending'`);
    return rows[0]?.n ?? 0;
}
/** The domain workers must create their mailbox on. Admin-settable. */
const ACCOUNT_DOMAIN_KEY = 'account_task_domain';
async function getAccountTaskDomain() {
    const saved = await getAppState(ACCOUNT_DOMAIN_KEY).catch(() => null);
    return (saved ?? '').trim() || config_1.ACCOUNT_TASK_DEFAULT_DOMAIN;
}
async function setAccountTaskDomain(domain) {
    const clean = String(domain ?? '').trim().toLowerCase().replace(/^@/, '');
    await setAppState(ACCOUNT_DOMAIN_KEY, clean);
    return clean;
}
/** The password workers set on the mailbox. Blank = do not tell them one. */
const ACCOUNT_PASSWORD_KEY = 'account_task_password';
async function getAccountTaskPassword() {
    const saved = await getAppState(ACCOUNT_PASSWORD_KEY).catch(() => null);
    return (saved ?? '').trim() || config_1.ACCOUNT_TASK_DEFAULT_PASSWORD;
}
async function setAccountTaskPassword(password) {
    // Trimmed, never lowercased: a password is not a domain.
    const clean = String(password ?? '').trim();
    await setAppState(ACCOUNT_PASSWORD_KEY, clean);
    return clean;
}
/** The recovery address workers put on the mailbox. Blank = do not ask for one. */
const ACCOUNT_RECOVERY_KEY = 'account_task_recovery';
async function getAccountTaskRecovery() {
    const saved = await getAppState(ACCOUNT_RECOVERY_KEY).catch(() => null);
    return (saved ?? '').trim() || config_1.ACCOUNT_TASK_DEFAULT_RECOVERY;
}
async function setAccountTaskRecovery(email) {
    // Lowercased, like the domain: an address is not case-sensitive in practice,
    // and two spellings of the same one would read as a change when it is not.
    const clean = String(email ?? '').trim().toLowerCase();
    await setAppState(ACCOUNT_RECOVERY_KEY, clean);
    return clean;
}
/** Whether the task is open at all. Off by default: a task with no domain set
 *  cannot be done, and one nobody is ready to review should not be advertised. */
const ACCOUNT_OPEN_KEY = 'account_task_open';
async function getAccountTaskOpen() {
    const raw = await getAppState(ACCOUNT_OPEN_KEY).catch(() => null);
    return raw === '1';
}
async function setAccountTaskOpen(open) {
    await setAppState(ACCOUNT_OPEN_KEY, open ? '1' : '0');
    return open;
}
// ── Which platforms each product's comments may be served on ─────────────────
//
// A product can be right for one site and wrong for another: what reads as
// natural under a TikTok video is not what an Instagram audience is there for,
// and a product with no Instagram landing page should not be advertised to
// Instagram traffic at all.
//
// Stored as { product: platform[] }. A product that is ABSENT is allowed
// everywhere — that is the default every product starts from, and it keeps this
// setting opt-in: nothing changes until an admin narrows something. An EMPTY
// array is a deliberate "nowhere", which is different, and is honoured.
const PRODUCT_PLATFORMS_KEY = 'comment_product_platforms';
async function getProductPlatforms() {
    const raw = await getAppState(PRODUCT_PLATFORMS_KEY).catch(() => null);
    if (!raw)
        return {};
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
            return {};
        const out = {};
        for (const [product, list] of Object.entries(parsed)) {
            if (!(0, config_1.isProduct)(product) || !Array.isArray(list))
                continue;
            out[product] = list
                .map((x) => String(x))
                .filter((p) => config_1.CLICK_PLATFORMS.includes(p));
        }
        return out;
    }
    catch {
        return {};
    }
}
async function setProductPlatforms(map) {
    const clean = {};
    for (const [product, list] of Object.entries(map ?? {})) {
        if (!(0, config_1.isProduct)(product) || !Array.isArray(list))
            continue;
        const platforms = Array.from(new Set(list
            .map((x) => String(x))
            .filter((p) => config_1.CLICK_PLATFORMS.includes(p))));
        // Every platform ticked is the same as no restriction. Stored as absent so
        // the default and the "all of them" case cannot drift apart, and so adding
        // a new platform later does not silently exclude it from every product.
        if (platforms.length === config_1.CLICK_PLATFORMS.length)
            continue;
        clean[product] = platforms;
    }
    await setAppState(PRODUCT_PLATFORMS_KEY, JSON.stringify(clean));
    return getProductPlatforms();
}
/**
 * The active products allowed on ONE platform, in their configured order.
 *
 * The order matters: serveCommentForUrl picks fairly among whatever this
 * returns, so silently reordering would change which product leads a video.
 */
async function activeProductsForPlatform(platform) {
    const [active, byProduct] = await Promise.all([
        getActiveCommentProducts().catch(() => []),
        getProductPlatforms().catch(() => ({})),
    ]);
    const p = String(platform ?? '');
    return active.filter((product) => {
        const allowed = byProduct[product];
        // Absent = everywhere. Present = exactly these, empty included.
        return allowed === undefined || allowed.includes(p);
    });
}
// Admin approves a user's pending pay (does NOT reset counters). The user then
// sees "(Approved)" instead of "(Unapproved)".
async function approveUserPay(userId) {
    await ensureAdminTables();
    // Snapshot the total being approved; earnings submitted later stay unapproved.
    const pending = await getUserPendingPayments(userId);
    await exports.pool.query(`INSERT INTO user_pay_status (user_id, approved_at, approved_amount) VALUES ($1, now(), $2)
     ON CONFLICT (user_id) DO UPDATE SET approved_at = now(), approved_amount = $2`, [userId, pending.total]);
}
// Inverse of approveUserPay (used by undo).
async function unapproveUserPay(userId) {
    await ensureAdminTables();
    await exports.pool.query('UPDATE user_pay_status SET approved_at = NULL, approved_amount = NULL WHERE user_id = $1', [userId]);
}
// Permanently delete a user and all of their data (admin action). Best-effort
// deletes the user's uploaded blobs (screenshots + videos) too. Broadcast admin
// messages are kept; only messages targeted at this user are removed.
/**
 * A blocked user being deleted is blocked FOR GOOD.
 *
 * The block row outlives the delete (it is keyed by email, bank and TikTok, not
 * only by the user id), but a 'bank' or 'tiktok' block is one the person can
 * clear themselves by entering a new value — so a deleted, blocked person could
 * sign in with the same Google account, fix one field and be back. Deleting
 * someone who is blocked means they are not coming back: the block becomes
 * 'forever' and records every identifier they had, so the same email, bank
 * account or TikTok profile is refused at sign-in and at registration.
 *
 * Read before anything is deleted, since the profile is what holds the bank
 * account and the TikTok link. Returns whether a block was sealed.
 */
async function sealBlockOnDelete(userId) {
    await ensureBlockedUserTable();
    const [info, profile] = await Promise.all([
        getUserNameEmail(userId).catch(() => null),
        getUserProfile(userId).catch(() => null),
    ]);
    const email = (info?.email || '').trim().toLowerCase() || null;
    const { rowCount } = await exports.pool.query(`UPDATE blocked_user
        SET reason      = 'forever',
            email       = COALESCE(email, $2),
            bank_norm   = COALESCE($3, bank_norm),
            tiktok_norm = COALESCE($4, tiktok_norm)
      WHERE user_id = $1 OR (email IS NOT NULL AND email = $2)`, [userId, email, normalizeBank(profile?.bank_account), normalizeProfileUrl(profile?.tiktok_url)]);
    return (rowCount ?? 0) > 0;
}
async function deleteUser(userId) {
    await Promise.all([ensureAdminTables(), ensurePromoTables()]);
    // First, while their profile still exists.
    await sealBlockOnDelete(userId);
    // Collect the user's uploaded blob URLs before removing the rows.
    let blobUrls = [];
    try {
        const [shots, vids] = await Promise.all([
            exports.pool.query('SELECT blob_url FROM comment_screenshot WHERE user_id = $1', [userId]),
            exports.pool.query('SELECT url FROM video_submission WHERE user_id = $1', [userId]),
        ]);
        blobUrls = [...shots.rows.map((r) => r.blob_url), ...vids.rows.map((r) => r.url)].filter(Boolean);
    }
    catch {
        /* ignore — blob cleanup is best-effort */
    }
    const userTables = [
        'clicked_link', 'user_profile', 'user_login_day', 'user_reset', 'user_product',
        'video_access', 'video_submission', 'message_read', 'message_reply',
        'commented_submission', 'comment_screenshot', 'comment_pay_marker',
        'user_pay_status', 'app_token', 'promo_download', 'promo_link', 'promo_account',
    ];
    // Keyed by reply, not by user, so it cannot ride along in the loop below —
    // and left behind it would mark a future reply as already dealt with.
    await exports.pool
        .query(`DELETE FROM admin_reply_read WHERE reply_id IN
         (SELECT id FROM message_reply WHERE user_id = $1)`, [userId])
        .catch(() => { });
    for (const t of userTables) {
        await exports.pool.query(`DELETE FROM ${t} WHERE user_id = $1`, [userId]).catch(() => { });
    }
    // Messages targeted at this user (keep broadcasts, target_user_id IS NULL).
    await exports.pool.query('DELETE FROM admin_message WHERE target_user_id = $1', [userId]).catch(() => { });
    // Better Auth tables — remove sessions/accounts before the user row.
    await exports.pool.query('DELETE FROM session WHERE "userId" = $1', [userId]).catch(() => { });
    await exports.pool.query('DELETE FROM account WHERE "userId" = $1', [userId]).catch(() => { });
    await exports.pool.query('DELETE FROM "user" WHERE id = $1', [userId]);
    // Best-effort: delete the user's uploaded blobs so they don't linger.
    for (const url of blobUrls) {
        await (0, blob_1.del)(url).catch(() => { });
    }
}
// Admin marks a user paid: reset all pending counters and record the paid
// amount so the user sees it once on next login. Returns the amount paid plus
// an undo descriptor capturing exactly what changed.
// ── PAYMENT LOG: every "Mark paid", for the admin's "last 10 payment days" ──
//
// user_pay_status keeps only a worker's LAST payment, so nothing could say what
// was paid out on a given day. Every payment is now a row here; undoing it
// deletes the row. The payments made before the log existed are read back once
// from the snapshot the dashboard saves just before each payment (its
// pendingTotal), so the history does not start empty.
/** The timezone payment days are counted in. */
const PAY_DAY_TZ = 'Africa/Addis_Ababa';
/** A snapshot total above this is not a real payment (one test row holds 1.3 billion). */
const PAY_BACKFILL_MAX = 100000;
let payLogReady = null;
function ensurePayLog() {
    if (!payLogReady) {
        payLogReady = (async () => {
            await exports.pool.query(`
        CREATE TABLE IF NOT EXISTS pay_log (
          id       BIGSERIAL PRIMARY KEY,
          user_id  TEXT NOT NULL,
          amount   NUMERIC NOT NULL,
          paid_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          source   TEXT NOT NULL DEFAULT 'paid'
        );
        CREATE INDEX IF NOT EXISTS pay_log_paid_at ON pay_log (paid_at DESC);
        -- What the payment was for, by genre (apportionPayByGenre), recorded
        -- when it is made. Null on payments made before this existed.
        ALTER TABLE pay_log ADD COLUMN IF NOT EXISTS by_genre JSONB;
      `);
            // The backfill, once: snapshots older than the first logged payment.
            await ensureSnapshotTable();
            await exports.pool.query(`INSERT INTO pay_log (user_id, amount, paid_at, source)
         SELECT s.user_id, (s.snapshot->>'pendingTotal')::numeric, s.created_at, 'snapshot'
           FROM user_snapshot s
          WHERE NOT EXISTS (SELECT 1 FROM pay_log WHERE source = 'snapshot')
            AND jsonb_typeof(s.snapshot->'pendingTotal') = 'number'
            AND (s.snapshot->>'pendingTotal')::numeric > 0
            AND (s.snapshot->>'pendingTotal')::numeric <= $1
            AND s.created_at < COALESCE((SELECT min(paid_at) FROM pay_log WHERE source = 'paid'), now())`, [PAY_BACKFILL_MAX]);
        })().catch((e) => {
            payLogReady = null;
            throw e;
        });
    }
    return payLogReady;
}
/**
 * One payment's birr divided between genres, the way the pay card divides it:
 * the comment pay in proportion to the worker's own links per genre over the
 * same window, the referral commission in proportion to their members' links,
 * and the rest (videos, reposts — work with no genre) as 'other'. A part with
 * no links to divide it by stays 'unsplit' rather than being guessed.
 */
function apportionPayByGenre(parts, w) {
    const out = {};
    const add = (k, v) => { if (v > 0)
        out[k] = (out[k] ?? 0) + v; };
    const split = (amount, weights = {}) => {
        const t = Object.values(weights).reduce((a, b) => a + (Number(b) || 0), 0);
        if (amount <= 0)
            return;
        if (t <= 0)
            return add('unsplit', amount);
        for (const [g, n] of Object.entries(weights))
            add(g === '(none)' ? 'unsplit' : g, (amount * (Number(n) || 0)) / t);
    };
    split(parts.comments, w?.own);
    split(parts.referrals, w?.referral);
    add('other', parts.total - Math.max(0, parts.comments) - Math.max(0, parts.referrals));
    for (const k of Object.keys(out))
        out[k] = Math.round(out[k] * 100) / 100;
    return out;
}
/**
 * The first click on a product outside the humanizer genre: cocodly, 2026-10-17
 * 13:22 UTC (measured from clicked_link; tintfolio was clicked earlier but was a
 * humanizer product then). A payment made before it can only have been for
 * humanizer work — which matters because the snapshots of those payments
 * predate the per-genre link counts and could otherwise not be split at all.
 */
const ONLY_HUMANIZER_BEFORE = Date.parse('2026-10-17T13:22:11Z');
/** The last `n` days on which any payment was made, newest first. */
async function getRecentPayDays(n = 10) {
    await ensurePayLog();
    await ensureSnapshotTable();
    // One row PER PAYMENT, with its recorded split — or, for payments made
    // before the split was recorded, the snapshot saved just before it (Mark
    // paid saves one a moment earlier; the backfilled rows ARE snapshots).
    const { rows } = await exports.pool.query(`WITH d AS (
       SELECT DISTINCT (paid_at AT TIME ZONE $2)::date AS day FROM pay_log ORDER BY 1 DESC LIMIT $1
     )
     SELECT (l.paid_at AT TIME ZONE $2)::date::text AS day, l.user_id,
            COALESCE(NULLIF(u.name, ''), u.email) AS name,
            l.amount::text AS amount, l.paid_at, l.by_genre,
            s.snapshot->'payClicksByGenre' AS w_own,
            s.snapshot->'referralClicksByGenre' AS w_ref
       FROM pay_log l
       JOIN d ON d.day = (l.paid_at AT TIME ZONE $2)::date
       LEFT JOIN "user" u ON u.id = l.user_id
       LEFT JOIN LATERAL (
         SELECT snapshot FROM user_snapshot
          WHERE l.by_genre IS NULL AND user_id = l.user_id
            AND created_at BETWEEN l.paid_at - interval '15 minutes' AND l.paid_at + interval '1 minute'
          ORDER BY created_at DESC LIMIT 1
       ) s ON true`, [n, PAY_DAY_TZ]);
    const byDay = new Map();
    for (const r of rows) {
        const d = byDay.get(r.day) ?? {
            day: r.day, total: 0, workers: 0, payments: 0, people: [],
            byGenre: {}, estimated: false, who: new Map(),
        };
        const amt = Math.round(Number(r.amount) * 100) / 100;
        d.total += amt;
        d.payments += 1;
        const p = d.who.get(r.user_id) ?? { name: r.name ?? r.user_id.slice(0, 8), amount: 0 };
        p.amount += amt;
        d.who.set(r.user_id, p);
        let split = r.by_genre;
        if (!split) {
            if (new Date(r.paid_at).getTime() < ONLY_HUMANIZER_BEFORE && !Object.keys(r.w_own ?? {}).length) {
                // Before any other genre was served there was nothing else it could
                // have been for — exact, not an estimate.
                split = { humanizer: amt };
            }
            else {
                // Rebuilt: no comment/referral breakdown was kept, so the whole amount
                // is divided by the worker's own links (comment pay is nearly all of it).
                split = apportionPayByGenre({ comments: amt, referrals: 0, total: amt }, { own: { ...(r.w_own ?? {}) } });
                d.estimated = true;
            }
        }
        for (const [g, v] of Object.entries(split))
            d.byGenre[g] = (d.byGenre[g] ?? 0) + Number(v || 0);
        byDay.set(r.day, d);
    }
    return Array.from(byDay.values())
        .map(({ who, ...d }) => ({
        ...d,
        total: Math.round(d.total * 100) / 100,
        workers: who.size,
        people: Array.from(who.values())
            .map((p) => ({ ...p, amount: Math.round(p.amount * 100) / 100 }))
            .sort((a, b) => b.amount - a.amount),
        byGenre: Object.fromEntries(Object.entries(d.byGenre).map(([g, v]) => [g, Math.round(v * 100) / 100]).filter(([, v]) => Number(v) > 0)),
    }))
        .sort((a, b) => b.day.localeCompare(a.day));
}
async function markUserPaid(userId) {
    await Promise.all([ensureAdminTables(), ensurePromoTables()]);
    const pending = await getUserPendingPayments(userId); // amount BEFORE resetting
    const amount = pending.total;
    // WHAT IT IS FOR, BY GENRE — measured now, before the markers below move the
    // window the weights are read over. Never allowed to fail the payment.
    const byGenre = await getResetAt()
        .then((resetAt) => getPayGenreWeights(resetAt))
        .then((w) => apportionPayByGenre({ comments: pending.comments.birr, referrals: pending.referrals.birr, total: amount }, w[userId]))
        .catch(() => null);
    // Capture prior state so undo can restore it exactly.
    const mk = await exports.pool.query('SELECT paid_at FROM comment_pay_marker WHERE user_id = $1', [userId]);
    const prevMarkerPaidAt = mk.rows[0]?.paid_at ? new Date(mk.rows[0].paid_at).toISOString() : null;
    const rmk = await exports.pool.query('SELECT paid_at FROM referral_pay_marker WHERE user_id = $1', [userId]);
    const prevReferralPaidAt = rmk.rows[0]?.paid_at
        ? new Date(rmk.rows[0].paid_at).toISOString()
        : null;
    const st = await exports.pool.query('SELECT approved_at, approved_amount, last_paid_amount, last_paid_at, paid_ack FROM user_pay_status WHERE user_id = $1', [userId]);
    const s = st.rows[0];
    const prevStatus = s
        ? {
            approved_at: s.approved_at ? new Date(s.approved_at).toISOString() : null,
            approved_amount: s.approved_amount != null ? Number(s.approved_amount) : null,
            last_paid_amount: s.last_paid_amount != null ? Number(s.last_paid_amount) : null,
            last_paid_at: s.last_paid_at ? new Date(s.last_paid_at).toISOString() : null,
            paid_ack: s.paid_ack,
        }
        : null;
    const v = await exports.pool.query('UPDATE video_submission SET paid = true WHERE user_id = $1 AND paid = false RETURNING id', [userId]);
    const p = await exports.pool.query('UPDATE promo_link SET paid = true WHERE user_id = $1 AND paid = false RETURNING id', [userId]);
    await exports.pool.query(`INSERT INTO comment_pay_marker (user_id, paid_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET paid_at = now()`, [userId]);
    // The commission was part of `amount`, so it has to be cleared by the same
    // payment. Its own marker: clearing it through comment_pay_marker would mean
    // paying a worker also wiped the commission owed to whoever referred them.
    await exports.pool.query(`INSERT INTO referral_pay_marker (user_id, paid_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET paid_at = now()`, [userId]);
    await exports.pool.query(`INSERT INTO user_pay_status (user_id, last_paid_amount, last_paid_at, paid_ack, approved_at, approved_amount)
     VALUES ($1, $2, now(), false, NULL, NULL)
     ON CONFLICT (user_id) DO UPDATE SET
       last_paid_amount = $2, last_paid_at = now(), paid_ack = false, approved_at = NULL, approved_amount = NULL`, [userId, amount]);
    // The payment log. Never allowed to fail the payment itself.
    const logged = await ensurePayLog()
        .then(() => exports.pool.query('INSERT INTO pay_log (user_id, amount, by_genre) VALUES ($1, $2, $3) RETURNING id', [userId, amount, byGenre ? JSON.stringify(byGenre) : null]))
        .then((r) => Number(r.rows[0]?.id ?? 0))
        .catch(() => 0);
    return {
        amount,
        undo: {
            payLogId: logged || undefined,
            videoIds: v.rows.map((r) => r.id),
            promoIds: p.rows.map((r) => r.id),
            prevMarkerPaidAt,
            prevReferralPaidAt,
            prevStatus,
        },
    };
}
// Reverse a markUserPaid using its undo descriptor.
async function undoMarkPaid(userId, u) {
    await Promise.all([ensureAdminTables(), ensurePromoTables()]);
    if (u.payLogId) {
        await ensurePayLog()
            .then(() => exports.pool.query('DELETE FROM pay_log WHERE id = $1 AND user_id = $2', [u.payLogId, userId]))
            .catch(() => { });
    }
    if (u.videoIds.length) {
        await exports.pool.query('UPDATE video_submission SET paid = false WHERE id = ANY($1::bigint[])', [u.videoIds]);
    }
    if (u.promoIds.length) {
        await exports.pool.query('UPDATE promo_link SET paid = false WHERE id = ANY($1::bigint[])', [u.promoIds]);
    }
    if (u.prevMarkerPaidAt) {
        await exports.pool.query(`INSERT INTO comment_pay_marker (user_id, paid_at) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET paid_at = $2`, [userId, u.prevMarkerPaidAt]);
    }
    else {
        await exports.pool.query('DELETE FROM comment_pay_marker WHERE user_id = $1', [userId]);
    }
    // Only touched when the descriptor carries the field. An undo recorded before
    // commissions existed says nothing about the referral marker, and `undefined`
    // must not be read as "there was none" — that would hand the referrer their
    // whole history again.
    if (u.prevReferralPaidAt !== undefined) {
        if (u.prevReferralPaidAt) {
            await exports.pool.query(`INSERT INTO referral_pay_marker (user_id, paid_at) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET paid_at = $2`, [userId, u.prevReferralPaidAt]);
        }
        else {
            await exports.pool.query('DELETE FROM referral_pay_marker WHERE user_id = $1', [userId]);
        }
    }
    if (u.prevStatus) {
        await exports.pool.query(`INSERT INTO user_pay_status (user_id, approved_at, approved_amount, last_paid_amount, last_paid_at, paid_ack)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id) DO UPDATE SET
         approved_at = $2, approved_amount = $3, last_paid_amount = $4, last_paid_at = $5, paid_ack = $6`, [userId, u.prevStatus.approved_at, u.prevStatus.approved_amount, u.prevStatus.last_paid_amount, u.prevStatus.last_paid_at, u.prevStatus.paid_ack]);
    }
    else {
        await exports.pool.query('DELETE FROM user_pay_status WHERE user_id = $1', [userId]);
    }
}
// Returns the amount the user was just paid, exactly once (the first call after
// a payout), then marks it acknowledged so it isn't shown again.
async function consumePayNotice(userId) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`UPDATE user_pay_status SET paid_ack = true
      WHERE user_id = $1 AND paid_ack = false AND last_paid_amount IS NOT NULL
      RETURNING last_paid_amount`, [userId]);
    const amt = rows[0]?.last_paid_amount;
    return amt != null ? Number(amt) : null;
}
// Per-user pending pay for the admin dashboard, in one batched pass.
async function getAllPendingPay() {
    await Promise.all([ensureAdminTables(), ensurePromoTables()]);
    const resetAt = await getResetAt();
    const [commented, video, promo, accounts, status, referrals] = await Promise.all([
        exports.pool.query(`SELECT cs.user_id, COALESCE(SUM(cs.count), 0)::float8 AS n,
              COALESCE(SUM(cs.count * ${(0, config_1.commentPayRateSql)('cs.platform')}), 0)::float8 AS pay,
              COALESCE(SUM(cs.count) FILTER (WHERE cs.platform = 'reddit'), 0)::float8 AS reddit
         FROM commented_submission cs
         LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         LEFT JOIN comment_pay_marker cpm ON cpm.user_id = cs.user_id
        WHERE cs.submitted_at >= GREATEST(
                $1::timestamptz,
                COALESCE(ur.reset_at, $1::timestamptz),
                COALESCE(cpm.paid_at, $1::timestamptz))
        GROUP BY cs.user_id`, [resetAt]),
        exports.pool.query(`SELECT user_id, COUNT(*)::int AS n FROM video_submission WHERE paid = false AND status = 'approved' GROUP BY user_id`),
        exports.pool.query(`SELECT user_id, COUNT(*)::int AS n FROM promo_link WHERE paid = false GROUP BY user_id`),
        exports.pool.query(`SELECT user_id,
              COUNT(*) FILTER (WHERE status = 'approved' AND paid = false)::int AS ok,
              COUNT(*) FILTER (WHERE status = 'pending')::int                  AS waiting
         FROM account_submission GROUP BY user_id`),
        exports.pool.query(`SELECT user_id, approved_at, approved_amount FROM user_pay_status`),
        // Commission per REFERRER. Note which markers appear and which do not: the
        // worker's own reset counts (their work is void for everyone), the
        // referrer's payout counts (it is what clears this), and the worker's
        // comment_pay_marker deliberately does NOT — paying a worker must not wipe
        // the commission owed to whoever brought them in.
        getAllReferralEarnings().catch(() => ({})),
    ]);
    const out = {};
    const ensure = (uid) => (out[uid] ?? (out[uid] = {
        comments: { count: 0, birr: 0 },
        video: { count: 0, birr: 0 },
        promo: { count: 0, birr: 0 },
        accounts: { count: 0, birr: 0 },
        referrals: { count: 0, birr: 0 },
        accountsAwaiting: { count: 0, birr: 0 },
        total: 0,
        approved: false,
        approvedBirr: 0,
        unapprovedBirr: 0,
    }));
    for (const r of commented.rows)
        ensure(r.user_id).comments = { count: r.n, birr: r.pay, reddit: r.reddit };
    for (const r of video.rows)
        ensure(r.user_id).video = { count: r.n, birr: r.n * config_1.VIDEO_PAYMENT_BIRR };
    for (const r of promo.rows)
        ensure(r.user_id).promo = { count: r.n, birr: r.n * config_1.PROMO_PAY_BIRR };
    for (const r of accounts.rows) {
        const p = ensure(r.user_id);
        p.accounts = { count: r.ok, birr: r.ok * config_1.ACCOUNT_PAY_BIRR };
        p.accountsAwaiting = { count: r.waiting, birr: r.waiting * config_1.ACCOUNT_PAY_BIRR };
    }
    for (const [uid, e] of Object.entries(referrals)) {
        ensure(uid).referrals = { count: e.comments, birr: e.birr };
    }
    const snapshots = {};
    for (const r of status.rows) {
        if (r.approved_at)
            ensure(r.user_id).approved = true;
        snapshots[r.user_id] = r.approved_amount != null ? Number(r.approved_amount) : null;
    }
    for (const uid of Object.keys(out)) {
        const p = out[uid];
        // Same rule as getUserPendingPayments, both halves of it: awaiting-validation
        // mailboxes are not payable, and VALIDATED ones are not in this total either
        // — they are paid on the Email tasks page.
        p.total = p.comments.birr + p.video.birr + p.promo.birr + p.referrals.birr;
        p.approvedBirr = p.approved ? Math.min(snapshots[uid] ?? 0, p.total) : 0;
        p.unapprovedBirr = Math.max(0, p.total - p.approvedBirr) + p.accountsAwaiting.birr;
    }
    return out;
}
// ── Promo download daily limit ───────────────────────────────────────────────
// How many videos the user has downloaded today, plus when the quota resets.
async function getPromoDownloadInfo(userId) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query(`SELECT
       (SELECT COUNT(*) FROM promo_download
          WHERE user_id = $1 AND downloaded_at >= date_trunc('day', now()))::int AS n,
       (extract(epoch from (date_trunc('day', now()) + interval '1 day')) * 1000)::bigint::text AS next_ms`, [userId]);
    return {
        usedToday: (rows[0]?.n ?? 0) >= config_1.PROMO_DOWNLOAD_DAILY_LIMIT,
        nextResetMs: Number(rows[0]?.next_ms ?? 0),
    };
}
// True if the user has already downloaded this specific video (re-downloads are
// always allowed and don't consume the daily quota).
async function hasDownloadedVideo(userId, videoId) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query('SELECT 1 FROM promo_download WHERE user_id = $1 AND video_id = $2', [userId, videoId]);
    return rows.length > 0;
}
async function countPromoDownloadsToday(userId) {
    await ensurePromoTables();
    const { rows } = await exports.pool.query(`SELECT COUNT(*)::int AS n FROM promo_download
      WHERE user_id = $1 AND downloaded_at >= date_trunc('day', now())`, [userId]);
    return rows[0]?.n ?? 0;
}
// Admin: all stored promo captions, keyed by product (for display).
async function getAllGeneratedPromo() {
    await ensurePromoGenTable();
    const { rows } = await exports.pool.query('SELECT product, titles, extra_tags, generated_at FROM generated_promo');
    const out = {};
    for (const r of rows) {
        out[r.product] = {
            titles: Array.isArray(r.titles) ? r.titles : [],
            extraTags: Array.isArray(r.extra_tags) ? r.extra_tags : [],
            generatedAt: r.generated_at ? new Date(r.generated_at).toISOString() : null,
        };
    }
    return out;
}
// The reset: move the "since last reset" window to now. Click history is NOT
// deleted (it's needed to keep already-opened links hidden) — the metrics just
// count from this new point, so all totals show as 0 again.
// Delete a set of screenshots (Blob files + DB rows). Blob deletion is
// best-effort so a reset never fails just because a file couldn't be removed.
async function deleteScreenshots(where, params) {
    const { rows } = await exports.pool.query(`SELECT blob_url FROM comment_screenshot ${where}`, params);
    const urls = rows.map((r) => r.blob_url).filter(Boolean);
    if (urls.length) {
        try {
            await (0, blob_1.del)(urls);
        }
        catch {
            /* ignore blob-deletion errors */
        }
    }
    await exports.pool.query(`DELETE FROM comment_screenshot ${where}`, params);
}
// Returns the previous global reset_at (ISO) so an undo can restore it. Deleted
// screenshots are NOT restorable.
async function resetAllData() {
    await ensureAdminTables();
    const prev = await exports.pool.query('SELECT reset_at FROM app_state WHERE id = 1');
    const prevIso = prev.rows[0]?.reset_at ? new Date(prev.rows[0].reset_at).toISOString() : new Date(0).toISOString();
    await exports.pool.query('UPDATE app_state SET reset_at = now() WHERE id = 1');
    // Reset wipes every user's uploaded screenshots from the backend.
    await deleteScreenshots('', []);
    return prevIso;
}
async function restoreGlobalReset(prevIso) {
    await ensureAdminTables();
    await exports.pool.query('UPDATE app_state SET reset_at = $1 WHERE id = 1', [prevIso]);
}
// Reset a single user: their "since reset" window moves to now, independent of
// the global reset. Effective window = the later of the global and per-user reset.
// Also deletes that user's uploaded screenshots (Blob files + DB rows).
// Returns the previous per-user reset_at (ISO) or null if none, for undo.
async function resetUserData(userId) {
    await ensureAdminTables();
    const prev = await exports.pool.query('SELECT reset_at FROM user_reset WHERE user_id = $1', [userId]);
    const prevIso = prev.rows[0]?.reset_at ? new Date(prev.rows[0].reset_at).toISOString() : null;
    await exports.pool.query(`INSERT INTO user_reset (user_id, reset_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET reset_at = now()`, [userId]);
    await deleteScreenshots('WHERE user_id = $1', [userId]);
    return prevIso;
}
async function restoreUserReset(userId, prevIso) {
    await ensureAdminTables();
    if (prevIso) {
        await exports.pool.query(`INSERT INTO user_reset (user_id, reset_at) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET reset_at = $2`, [userId, prevIso]);
    }
    else {
        await exports.pool.query('DELETE FROM user_reset WHERE user_id = $1', [userId]);
    }
}
async function recordLoginDay(userId) {
    await ensureAdminTables();
    await exports.pool.query(`INSERT INTO user_login_day (user_id, day) VALUES ($1, current_date)
     ON CONFLICT (user_id, day) DO NOTHING`, [userId]);
}
// True if the user has any login-day record (call BEFORE recordLoginDay to tell
// whether this is their very first login).
async function hasAnyLoginDay(userId) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT 1 FROM user_login_day WHERE user_id = $1 LIMIT 1', [userId]);
    return rows.length > 0;
}
// The product a user is assigned to advertise (null if unassigned).
async function getUserProduct(userId) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT product FROM user_product WHERE user_id = $1', [userId]);
    return rows[0]?.product ?? null;
}
async function setUserProduct(userId, product) {
    await ensureAdminTables();
    await exports.pool.query(`INSERT INTO user_product (user_id, product, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET product = EXCLUDED.product, updated_at = now()`, [userId, product]);
}
// Clear a user's product assignment (used when undoing the first assignment).
async function clearUserProduct(userId) {
    await ensureAdminTables();
    await exports.pool.query('DELETE FROM user_product WHERE user_id = $1', [userId]);
}
async function getVideoAccess(userId) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query('SELECT status FROM video_access WHERE user_id = $1', [userId]);
    return rows[0]?.status ?? null;
}
// User asks for permission. Never downgrades an already-approved user.
async function requestVideoAccess(userId) {
    await ensureAdminTables();
    await exports.pool.query(`INSERT INTO video_access (user_id, status) VALUES ($1, 'pending')
     ON CONFLICT (user_id) DO UPDATE SET status = 'pending', requested_at = now(), decided_at = NULL
     WHERE video_access.status <> 'approved'`, [userId]);
}
// Admin approves/rejects.
async function setVideoAccess(userId, status) {
    await ensureAdminTables();
    await exports.pool.query(`INSERT INTO video_access (user_id, status, decided_at) VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET status = $2, decided_at = now()`, [userId, status]);
}
async function addVideoSubmission(userId, url, filename, size) {
    await ensureAdminTables();
    await exports.pool.query('INSERT INTO video_submission (user_id, url, filename, size) VALUES ($1, $2, $3, $4)', [userId, url, filename, size]);
}
async function getVideoSubmissions(userId) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT id, url, filename, size, paid, status, reject_reason, uploaded_at::text AS uploaded_at
     FROM video_submission WHERE user_id = $1 ORDER BY uploaded_at DESC`, [userId]);
    return rows.map((r) => ({
        id: Number(r.id),
        url: r.url,
        filename: r.filename,
        size: Number(r.size ?? 0),
        paid: r.paid,
        status: r.status ?? 'pending',
        reject_reason: r.reject_reason,
        uploaded_at: r.uploaded_at,
    }));
}
async function setVideoPaid(id, paid) {
    await ensureAdminTables();
    await exports.pool.query('UPDATE video_submission SET paid = $2 WHERE id = $1', [id, paid]);
}
// Admin accept/reject a single submission. On reject with a reason, notify the
// user via an admin message. Returns the submission's owner + filename.
async function setVideoSubmissionStatus(id, status, reason) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`UPDATE video_submission
     SET status = $2, reject_reason = $3
     WHERE id = $1
     RETURNING user_id, filename`, [id, status, status === 'rejected' ? reason : null]);
    const r = rows[0];
    if (!r)
        return null;
    return { userId: r.user_id, filename: r.filename };
}
// targetUserId null = broadcast to every user.
async function addAdminMessage(targetUserId, body) {
    await ensureAdminTables();
    // Returns the row id so a caller that sends a message as part of a reversible
    // action (marking a payment) can withdraw it again on undo.
    const { rows } = await exports.pool.query('INSERT INTO admin_message (target_user_id, body) VALUES ($1, $2) RETURNING id', [targetUserId, body]);
    return Number(rows[0]?.id ?? 0);
}
// Messages a user hasn't dismissed yet (broadcast or addressed to them).
async function getUnreadMessages(userId) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT m.id, m.body, m.created_at::text AS created_at
     FROM admin_message m
     WHERE (m.target_user_id IS NULL OR m.target_user_id = $1)
       AND NOT EXISTS (
         SELECT 1 FROM message_read r WHERE r.message_id = m.id AND r.user_id = $1
       )
     ORDER BY m.created_at DESC`, [userId]);
    return rows.map((r) => ({ id: Number(r.id), body: r.body, created_at: r.created_at }));
}
async function markMessageRead(userId, messageId) {
    await ensureAdminTables();
    await exports.pool.query('INSERT INTO message_read (message_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [messageId, userId]);
}
// A user replies to an admin message. Only allowed for a message addressed to
// them (or a broadcast).
async function addMessageReply(userId, messageId, body) {
    await ensureAdminTables();
    const { rows } = await exports.pool.query(`SELECT 1 FROM admin_message WHERE id = $1 AND (target_user_id IS NULL OR target_user_id = $2)`, [messageId, userId]);
    if (rows.length === 0)
        return false;
    await exports.pool.query('INSERT INTO message_reply (message_id, user_id, body) VALUES ($1, $2, $3)', [messageId, userId, body]);
    return true;
}
// Admin: delete a single reply.
async function deleteMessageReply(replyId) {
    await ensureAdminTables();
    await exports.pool.query('DELETE FROM message_reply WHERE id = $1', [replyId]);
    // Its read-mark goes with it. Leaving one behind is a row that outlives what
    // it describes, and the only thing it can ever do is mark some future reply
    // as already dealt with.
    await exports.pool.query('DELETE FROM admin_reply_read WHERE reply_id = $1', [replyId]);
}
// Admin: delete a message and everything tied to it (replies + read receipts).
async function deleteAdminMessage(messageId) {
    await ensureAdminTables();
    await exports.pool.query(`DELETE FROM admin_reply_read WHERE reply_id IN
       (SELECT id FROM message_reply WHERE message_id = $1)`, [messageId]);
    await exports.pool.query('DELETE FROM message_reply WHERE message_id = $1', [messageId]);
    await exports.pool.query('DELETE FROM message_read WHERE message_id = $1', [messageId]);
    await exports.pool.query('DELETE FROM admin_message WHERE id = $1', [messageId]);
}
let ensuredPayAdj = null;
function ensurePayAdjustmentTable() {
    ensuredPayAdj ?? (ensuredPayAdj = exports.pool.query(`
    CREATE TABLE IF NOT EXISTS pay_adjustment (
      id                  BIGSERIAL PRIMARY KEY,
      user_id             TEXT NOT NULL,
      before_birr         NUMERIC NOT NULL,
      after_birr          NUMERIC NOT NULL,
      delta_comments      INT NOT NULL,
      referrer_delta_birr NUMERIC NOT NULL DEFAULT 0,
      by_email            TEXT,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS pay_adjustment_user_idx ON pay_adjustment (user_id, created_at DESC);
  `));
    return ensuredPayAdj;
}
/**
 * Every pending-pay edit for these users, newest first — what it was, what it
 * became, and who changed it. Kept forever: the edit itself is a comment
 * adjustment that a payout later folds into "paid", so without this log
 * nothing would show that the amount was ever different.
 */
async function getPayAdjustments(userIds) {
    var _a;
    await ensurePayAdjustmentTable();
    const { rows } = await exports.pool.query(`SELECT * FROM pay_adjustment
      WHERE ($1::text[] IS NULL OR user_id = ANY($1::text[]))
      ORDER BY created_at DESC`, [userIds?.length ? userIds : null]);
    const out = {};
    for (const r of rows) {
        ;
        (out[_a = r.user_id] ?? (out[_a] = [])).push({
            id: Number(r.id),
            beforeBirr: Number(r.before_birr),
            afterBirr: Number(r.after_birr),
            deltaComments: r.delta_comments,
            referrerDeltaBirr: Number(r.referrer_delta_birr),
            byEmail: r.by_email,
            at: new Date(r.created_at).toISOString(),
        });
    }
    return out;
}
async function adjustPendingPay(userId, newTotal, byEmail = null) {
    const before = await getUserPendingPayments(userId);
    const floor = before.total - before.comments.birr;
    if (!Number.isFinite(newTotal) || newTotal < floor) {
        throw new Error(`Pending pay cannot go below ${floor} birr: that much is videos, reposts and referral ` +
            'commission, which are not changed here.');
    }
    const deltaComments = Math.round((newTotal - before.total) / config_1.COMMENT_PAY_RATE);
    if (deltaComments !== 0) {
        await addCommentedSubmission(userId, 'adjustment', deltaComments, null);
    }
    const after = await getUserPendingPayments(userId);
    // THE HISTORY: what it was, what it became, and the commission it moved.
    if (deltaComments !== 0) {
        await ensurePayAdjustmentTable();
        const referred = await exports.pool
            .query('SELECT 1 FROM referral WHERE user_id = $1', [userId])
            .then((r) => (r.rowCount ?? 0) > 0)
            .catch(() => false);
        await exports.pool.query(`INSERT INTO pay_adjustment (user_id, before_birr, after_birr, delta_comments, referrer_delta_birr, by_email)
       VALUES ($1, $2, $3, $4, $5, $6)`, [userId, before.total, after.total, deltaComments, referred ? deltaComments * config_1.REFERRAL_PAY_RATE : 0, byEmail]);
    }
    return { deltaComments, before, after };
}
async function addCommentedSubmission(userId, platform, count, sampleUrl) {
    await ensureAdminTables();
    await exports.pool.query('INSERT INTO commented_submission (user_id, platform, count, sample_url) VALUES ($1, $2, $3, $4)', [userId, platform, count, sampleUrl]);
}
async function addScreenshot(userId, platform, blobUrl) {
    await ensureAdminTables();
    await exports.pool.query('INSERT INTO comment_screenshot (user_id, platform, blob_url) VALUES ($1, $2, $3)', [userId, platform, blobUrl]);
}
// How many days the admin dashboard's daily-clicks table covers.
exports.ADMIN_DAILY_CLICK_DAYS = 7;
async function getAutoUpdateTimes() {
    const ms = (v) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null;
    };
    const [doneAt, upTo, running, cycle] = await Promise.all([
        getAppState('pipeline_served_done_at').catch(() => null),
        getAppState('pipeline_served_to').catch(() => null),
        getAppState('pipeline_served_running').catch(() => null),
        exports.pool
            .query('SELECT started_at, finished_at FROM pipeline_cycle ORDER BY started_at DESC LIMIT 1')
            .then((r) => r.rows[0] ?? null)
            .catch(() => null),
    ]);
    return {
        servedCheckAt: ms(doneAt),
        servedUpTo: ms(upTo),
        servedRunning: running === '1',
        cycleStartedAt: cycle ? new Date(cycle.started_at).toISOString() : null,
        cycleFinishedAt: cycle?.finished_at ? new Date(cycle.finished_at).toISOString() : null,
    };
}
/**
 * Each worker's TikTok handle(s), lowercased: the @name in their profile link,
 * and the handle a presence check learned. A comment the scan found is THEIRS
 * when its username is one of these.
 */
const WORKER_HANDLES_SQL = `
  SELECT user_id, lower(substring(tiktok_url from '@([^/?#]+)')) AS handle
    FROM user_profile WHERE tiktok_url ~ '@[^/?#]+'
  UNION
  SELECT user_id, lower(handle) FROM tiktok_account`;
/**
 * The links clicked on one calendar day for one product ('(none)' = clicks
 * with no product), most-clicked first. The day is cut the same way the
 * daily-clicks table cuts it (clicked_at::date), so the list adds up to the
 * number that was clicked.
 */
async function getDayLinks(day, product, limit = 5000) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
        throw new Error('Bad day');
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT cl.url, MAX(cl.platform) AS platform, COUNT(*)::int AS clicks, MAX(cl.clicked_at) AS last,
            MAX(s.our_count)::int AS ours
       FROM clicked_link cl
       LEFT JOIN link_comment_scan s ON s.url = cl.url
      WHERE cl.clicked_at::date = $1::date
        AND COALESCE(NULLIF(cl.product, ''), '(none)') = $2
      GROUP BY cl.url
      ORDER BY clicks DESC, last DESC
      LIMIT $3`, [day, product, limit]);
    return rows.map((r) => ({
        url: r.url,
        platform: r.platform,
        clicks: r.clicks,
        last: new Date(r.last).toISOString(),
        ours: r.ours === null || r.ours === undefined ? null : Number(r.ours),
    }));
}
/**
 * The links behind a "by platform" cell of the daily-clicks table: clicked on
 * `day` on `platform`, by products in `products` (null = every click) — the
 * same cut the cell's count was made with. Each link carries who clicked it and
 * the comment(s) they were handed, which is what a Reddit post is checked for.
 */
async function getDayPlatformLinks(day, platform, products, limit = 5000) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
        throw new Error('Bad day');
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT cl.url, COUNT(*)::int AS clicks, MAX(cl.clicked_at) AS last,
            MAX(s.our_count)::int AS ours,
            array_remove(array_agg(DISTINCT COALESCE(NULLIF(u.name, ''), u.email)), NULL) AS workers,
            array_remove(array_agg(DISTINCT NULLIF(btrim(cl.served_comment), '')), NULL) AS comments
       FROM clicked_link cl
       LEFT JOIN link_comment_scan s ON s.url = cl.url
       LEFT JOIN "user" u ON u.id = cl.user_id
      WHERE cl.clicked_at::date = $1::date
        AND COALESCE(NULLIF(cl.platform, ''), '(none)') = $2
        AND ($3::text[] IS NULL OR cl.product = ANY($3::text[]))
      GROUP BY cl.url
      ORDER BY last DESC
      LIMIT $4`, [day, platform, products, limit]);
    return rows.map((r) => ({
        url: r.url,
        platform,
        clicks: r.clicks,
        last: new Date(r.last).toISOString(),
        ours: r.ours === null || r.ours === undefined ? null : Number(r.ours),
        workers: r.workers ?? [],
        comments: r.comments ?? [],
    }));
}
/**
 * The TikTok links behind a "with the worker's own comment" cell: clicked on
 * `day`, and carrying a comment of ours posted by the TikTok account of a
 * worker who was served the link. Same cut as the table's count —
 *
 * - `product` given (a product row): clicks for that product, and the worker's
 *   comment must name that product;
 * - `product` null (the TikTok platform row): any product in `products` (null =
 *   every click), and the comment may name any of ours.
 *
 * `handles` are the worker accounts whose comment was found there.
 */
async function getDayOwnLinks(day, product, products, limit = 5000) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
        throw new Error('Bad day');
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`WITH h AS (${WORKER_HANDLES_SQL}),
          w AS (SELECT DISTINCT p.url, p.product, h.user_id, lower(p.username) AS handle
                  FROM link_product_comment p JOIN h ON h.handle = lower(p.username)),
          c AS (SELECT cl.* FROM clicked_link cl
                 WHERE cl.clicked_at::date = $1::date
                   AND cl.platform = 'tiktok'
                   AND ($2::text IS NULL OR cl.product = $2::text)
                   AND ($3::text[] IS NULL OR cl.product = ANY($3::text[]))),
          hit AS (SELECT c.url, array_agg(DISTINCT w.handle) AS handles
                    FROM c JOIN w ON w.url = c.url AND w.user_id = c.user_id
                                 AND ($2::text IS NULL OR w.product = c.product)
                   GROUP BY c.url)
     SELECT c.url, MAX(c.platform) AS platform, COUNT(*)::int AS clicks, MAX(c.clicked_at) AS last,
            MAX(s.our_count)::int AS ours, hit.handles
       FROM c
       JOIN hit ON hit.url = c.url
       LEFT JOIN link_comment_scan s ON s.url = c.url
      GROUP BY c.url, hit.handles
      ORDER BY clicks DESC, last DESC
      LIMIT $4`, [day, product, products, limit]);
    return rows.map((r) => ({
        url: r.url,
        platform: r.platform,
        clicks: r.clicks,
        last: new Date(r.last).toISOString(),
        ours: r.ours === null || r.ours === undefined ? null : Number(r.ours),
        handles: (r.handles ?? []).filter(Boolean),
    }));
}
/**
 * The links one worker clicked on one platform since their reset — the same
 * window as the card's "clicked" and "commented" counts — most recent first.
 * For checking a worker's Reddit comment count (Reddit pays more) against what
 * they actually opened.
 */
async function getUserPlatformLinks(userId, platform, limit = 5000) {
    await ensureClickedTable();
    const resetAt = await getResetAt();
    const { rows } = await exports.pool.query(`SELECT cl.url, COUNT(*)::int AS clicks, MIN(cl.clicked_at) AS first, MAX(cl.clicked_at) AS last,
            MAX(NULLIF(cl.product, '')) AS product
       FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
      WHERE cl.user_id = $1 AND cl.platform = $2
        AND cl.clicked_at >= GREATEST($3::timestamptz, COALESCE(ur.reset_at, $3::timestamptz))
      GROUP BY cl.url
      ORDER BY last DESC
      LIMIT $4`, [userId, platform, resetAt, limit]);
    return rows.map((r) => ({
        url: r.url,
        clicks: r.clicks,
        first: new Date(r.first).toISOString(),
        last: new Date(r.last).toISOString(),
        product: r.product,
    }));
}
// Clicks per product since `resetAt`, plus the last N days of clicks (total and
// split by product). Kept out of getAdminData's big Promise.all so the shape
// stays readable; runs as one round-trip each.
async function getClickAggregates(resetAt, 
/**
 * Only clicks stamped with one of these products, or every click when null.
 *
 * The admin's master genre switch passes its genre's products. A click knows
 * which product it was made for (clicked_link.product, frozen at click time),
 * so this is an exact cut, not an estimate. Clicks with no product stamped
 * belong to no genre and fall outside every one of them.
 */
products = null) {
    var _a, _b;
    const days = exports.ADMIN_DAILY_CLICK_DAYS;
    const [totals, daily, tiktok, tiktokByProduct] = await Promise.all([
        exports.pool.query(`SELECT COALESCE(NULLIF(cl.product, ''), '(none)') AS product, COUNT(*)::int AS n
         FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
        WHERE cl.clicked_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
          AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
        GROUP BY 1`, [resetAt, products]),
        // generate_series zero-fills days with no clicks, so the table always shows
        // the full window instead of silently skipping quiet days.
        exports.pool.query(`SELECT d::date::text AS day,
              COALESCE(NULLIF(cl.product, ''), '(none)') AS product,
              COALESCE(NULLIF(cl.platform, ''), '(none)') AS platform,
              COUNT(cl.id)::int AS n
         FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, '1 day') d
         -- IN THE JOIN, not a WHERE: a WHERE on cl.product would drop the
         -- zero-filled days the series exists to keep, and a quiet day for this
         -- genre would vanish from the table instead of showing a 0.
         LEFT JOIN clicked_link cl ON cl.clicked_at::date = d::date
               AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
        GROUP BY 1, 2, 3 ORDER BY 1`, [days, products]),
        // TikTok's distinct links per day, and what the comment scan says of them.
        // "With ours" is any of our products' comments found on the video, whoever
        // posted it — the question is whether the link carries ours at all.
        // "With own" — the comment found is by the worker who was SERVED the link
        // (their TikTok handle), not just anyone's comment naming one of ours.
        exports.pool.query(`WITH h AS (${WORKER_HANDLES_SQL}),
            w AS (SELECT DISTINCT p.url, h.user_id
                    FROM link_product_comment p JOIN h ON h.handle = lower(p.username))
       SELECT d::date::text AS day,
              COUNT(DISTINCT cl.url)::int AS uniq,
              COUNT(DISTINCT s.url)::int AS scanned,
              COUNT(DISTINCT o.url)::int AS ours,
              COUNT(DISTINCT w.url)::int AS own
         FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, '1 day') d
         LEFT JOIN clicked_link cl ON cl.clicked_at::date = d::date
               AND cl.platform = 'tiktok'
               AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
         LEFT JOIN link_comment_scan s ON s.url = cl.url
         LEFT JOIN (SELECT DISTINCT url FROM link_product_comment) o ON o.url = cl.url
         LEFT JOIN w ON w.url = cl.url AND w.user_id = cl.user_id
        GROUP BY 1 ORDER BY 1`, [days, products]),
        // Per product: the links clicked FOR it, and how many carry ITS comments.
        exports.pool.query(`WITH h AS (${WORKER_HANDLES_SQL}),
            w AS (SELECT DISTINCT p.url, p.product, h.user_id
                    FROM link_product_comment p JOIN h ON h.handle = lower(p.username))
       SELECT cl.clicked_at::date::text AS day,
              cl.product,
              COUNT(DISTINCT cl.url)::int AS uniq,
              COUNT(DISTINCT s.url)::int AS scanned,
              COUNT(DISTINCT o.url)::int AS ours,
              COUNT(DISTINCT w.url)::int AS own
         FROM clicked_link cl
         LEFT JOIN link_comment_scan s ON s.url = cl.url
         LEFT JOIN (SELECT DISTINCT url, product FROM link_product_comment) o
                ON o.url = cl.url AND o.product = cl.product
         LEFT JOIN w ON w.url = cl.url AND w.user_id = cl.user_id AND w.product = cl.product
        WHERE cl.platform = 'tiktok' AND cl.product IS NOT NULL AND cl.product <> ''
          AND cl.clicked_at::date >= CURRENT_DATE - ($1::int - 1)
          AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
        GROUP BY 1, 2`, [days, products]),
    ]);
    const clicksByProduct = {};
    for (const r of totals.rows)
        clicksByProduct[r.product] = r.n;
    // Every day in the window, in order — the series guarantees they all appear.
    const allDays = Array.from(new Set(daily.rows.map((r) => r.day))).sort();
    const zero = () => allDays.map((day) => ({ day, count: 0 }));
    const dailyTotals = zero();
    const byProduct = {};
    const byPlatform = {};
    const idx = new Map(allDays.map((d, i) => [d, i]));
    for (const r of daily.rows) {
        if (!r.n)
            continue; // the LEFT JOIN's empty days come back as 0
        const i = idx.get(r.day);
        if (i === undefined)
            continue;
        // One row per (day, product, platform) now, so a day's total is the sum of
        // its rows rather than a single row's count.
        dailyTotals[i].count += r.n;
        (byProduct[_a = r.product ?? '(none)'] ?? (byProduct[_a] = zero()))[i].count += r.n;
        (byPlatform[_b = r.platform ?? '(none)'] ?? (byPlatform[_b] = zero()))[i].count += r.n;
    }
    return {
        clicksByProduct,
        dailyClicks: dailyTotals,
        dailyClicksByProduct: byProduct,
        dailyClicksByPlatform: byPlatform,
        dailyTiktokLinks: tiktok.rows.map((r) => ({
            day: r.day,
            unique: r.uniq,
            scanned: r.scanned,
            withOurs: r.ours,
            withOwn: r.own,
        })),
        dailyTiktokLinksByProduct: (() => {
            var _a;
            const out = {};
            for (const r of tiktokByProduct.rows) {
                const i = idx.get(r.day);
                if (i === undefined)
                    continue;
                const series = (out[_a = r.product] ?? (out[_a] = allDays.map((day) => ({ day, unique: 0, scanned: 0, withOurs: 0, withOwn: 0 }))));
                series[i] = { day: r.day, unique: r.uniq, scanned: r.scanned, withOurs: r.ours, withOwn: r.own };
            }
            return out;
        })(),
    };
}
// Everything the admin dashboard needs, all scoped to "since the last reset".
/**
 * When each user last did any work, whatever kind it was.
 *
 * FIVE TABLES, ONE ANSWER. A worker can be busy without clicking — uploading a
 * video, submitting reposts, sending mailboxes — so "idle" has to mean idle at
 * all of them, not just at the one that is easiest to query.
 *
 * NOT SCOPED TO THE RESET, deliberately. Every other count on the admin page is
 * measured from the reset because it is about output since then; this is about
 * whether somebody is still here, and a reset last Tuesday does not make a
 * fortnight of silence into three days of it.
 *
 * Cached with the click counts: it is five grouped aggregates and the answer
 * moves once a day per person.
 */
function getLastWorkByUser() {
    return (0, poolCache_1.cached)('lastWorkByUser', poolCache_1.TTL.clicks, getLastWorkByUserUncached);
}
async function getLastWorkByUserUncached() {
    await Promise.all([ensureAdminTables(), ensureClickedTable(), ensurePromoTables()]);
    const { rows } = await exports.pool.query(`SELECT user_id, max(at) AS at FROM (
       SELECT user_id, max(clicked_at)   AS at FROM clicked_link        GROUP BY user_id
       UNION ALL
       -- An admin's pay adjustment is not work the person did.
       SELECT user_id, max(submitted_at) AS at FROM commented_submission
        WHERE platform <> 'adjustment' GROUP BY user_id
       UNION ALL
       SELECT user_id, max(uploaded_at)  AS at FROM video_submission     GROUP BY user_id
       UNION ALL
       SELECT user_id, max(submitted_at) AS at FROM promo_link           GROUP BY user_id
       UNION ALL
       SELECT user_id, max(submitted_at) AS at FROM account_submission   GROUP BY user_id
     ) x GROUP BY user_id`);
    const out = {};
    for (const r of rows)
        out[r.user_id] = r.at.toISOString();
    return out;
}
function getPayGenreWeights(resetAt) {
    // resetAt is IN the key. It is an argument, and the 60s TTL would otherwise
    // keep serving weights measured from the old floor for a minute after a
    // reset, against pay that is not cached at all.
    return (0, poolCache_1.cached)(`payGenreWeights:${resetAt.getTime()}`, poolCache_1.TTL.clicks, () => getPayGenreWeightsUncached(resetAt));
}
async function getPayGenreWeightsUncached(resetAt) {
    await Promise.all([ensureAdminTables(), ensureClickedTable(), ensureReferralTables()]);
    const [own, referral] = await Promise.all([
        // THE SAME FLOOR THE COMMENT PAY USES. getUserPendingPayments counts
        // comments from GREATEST(global reset, their reset, their last comment
        // payout); the clicks that divide that pay have to start at the same
        // instant or the weights describe a different period than the money.
        exports.pool.query(`WITH win AS (
         SELECT u.user_id,
                GREATEST($1::timestamptz,
                         COALESCE(ur.reset_at, $1::timestamptz),
                         COALESCE(cpm.paid_at, $1::timestamptz)) AS floor_at
           FROM (SELECT DISTINCT user_id FROM commented_submission) u
           LEFT JOIN user_reset ur          ON ur.user_id  = u.user_id
           LEFT JOIN comment_pay_marker cpm ON cpm.user_id = u.user_id
       )
       SELECT cl.user_id, COALESCE(cl.product, '') AS product, COUNT(*)::int AS n
         FROM clicked_link cl JOIN win w ON w.user_id = cl.user_id
        WHERE cl.clicked_at >= w.floor_at
        GROUP BY 1, 2`, [resetAt]),
        // The commission window, floored by the REFERRER's payout alone. Grouped
        // onto the referrer: these are their members' clicks, which is what their
        // commission is a share of.
        exports.pool.query(`WITH win AS (
         SELECT r.referrer_id, r.user_id AS member_id,
                GREATEST($1::timestamptz, COALESCE(rpm.paid_at, $1::timestamptz)) AS floor_at
           FROM referral r
           LEFT JOIN referral_pay_marker rpm ON rpm.user_id = r.referrer_id
       )
       SELECT w.referrer_id, COALESCE(cl.product, '') AS product, COUNT(*)::int AS n
         FROM win w
         JOIN clicked_link cl ON cl.user_id = w.member_id AND cl.clicked_at >= w.floor_at
        GROUP BY 1, 2`, [resetAt]),
    ]);
    const out = {};
    const slot = (id) => (out[id] ?? (out[id] = { own: {}, referral: {} }));
    // STRICT, NOT genreOfProduct: that falls back to 'humanizer' for anything it
    // does not know, which would quietly file an unstamped click as humanizer
    // money. An unknown product is its own bucket and the dashboard says so.
    const bucket = (product) => config_1.PRODUCT_GENRE[product] ?? '(none)';
    for (const r of own.rows) {
        const g = slot(r.user_id).own;
        g[bucket(r.product)] = (g[bucket(r.product)] ?? 0) + r.n;
    }
    for (const r of referral.rows) {
        const g = slot(r.referrer_id).referral;
        g[bucket(r.product)] = (g[bucket(r.product)] ?? 0) + r.n;
    }
    return out;
}
async function getAdminData(
/**
 * The admin's master genre. Every CLICK below is cut to its products, so the
 * Links-clicked figure, the per-day table, each worker's clicks and the pay
 * apportioned from them are all about one genre at once.
 *
 * What it cannot cut: comment reports carry a platform and a count and no
 * product, so comment totals stay all-genre and are labelled that way on the
 * page. Omitted, everything is all-genre, which is how this behaved before
 * the switch existed.
 */
genre = null) {
    var _a, _b;
    await Promise.all([ensureAdminTables(), ensureClickedTable(), ensureUserProfileTable()]);
    const resetAt = await getResetAt();
    // null, not [], for "every product": an empty array would match nothing and
    // turn an unknown genre into an empty dashboard rather than a full one.
    const genreProducts = genre && (0, config_1.isGenre)(genre) ? (0, config_1.productsInGenre)(genre) : null;
    const [users, clicks, userResets, daily, logins, commented, samples, shots, profiles, dailyComments, products, videoAccess, videoSubs, replies, promoLinkRows,] = (await Promise.all([
        exports.pool.query(`SELECT id, name, email, image, "createdAt"::text AS created_at FROM "user" ORDER BY "createdAt"`),
        exports.pool.query(
        // Product comes back beside the platform so the page can split a
        // worker's clicks by genre as well as by site. One row per
        // (user, platform, product) now, so the reader below must ADD rather
        // than assign.
        `SELECT cl.user_id, cl.platform, COALESCE(cl.product, '') AS product, COUNT(*)::int AS n
         FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
         WHERE cl.clicked_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
           AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
         GROUP BY cl.user_id, cl.platform, cl.product`, [resetAt, genreProducts]),
        // Who was reset on their own, and when. Every count above is measured
        // from GREATEST(global, theirs), so a rate has to divide by the same
        // thing or it is arithmetic on two different periods.
        exports.pool.query(`SELECT user_id, reset_at::date::text AS day FROM user_reset`),
        exports.pool.query(`SELECT cl.user_id, cl.clicked_at::date::text AS day, COUNT(*)::int AS n
         FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
         WHERE cl.clicked_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
           AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
         GROUP BY cl.user_id, day ORDER BY day`, [resetAt, genreProducts]),
        exports.pool.query(`SELECT uld.user_id, uld.day::text AS day
         FROM user_login_day uld LEFT JOIN user_reset ur ON ur.user_id = uld.user_id
         WHERE uld.day >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))::date
         ORDER BY day`, [resetAt]),
        exports.pool.query(`SELECT cs.user_id, cs.platform, COALESCE(SUM(cs.count), 0)::float8 AS n
         FROM commented_submission cs LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         WHERE cs.submitted_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
         GROUP BY cs.user_id, cs.platform`, [resetAt]),
        exports.pool.query(`SELECT cs.user_id, cs.platform, cs.sample_url
         FROM commented_submission cs LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         WHERE cs.submitted_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
           AND cs.sample_url IS NOT NULL AND cs.sample_url <> ''
         ORDER BY cs.submitted_at`, [resetAt]),
        exports.pool.query(`SELECT cst.user_id, cst.platform, cst.blob_url, cst.uploaded_at::text AS uploaded_at
         FROM comment_screenshot cst LEFT JOIN user_reset ur ON ur.user_id = cst.user_id
         WHERE cst.uploaded_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
         ORDER BY cst.uploaded_at`, [resetAt]),
        exports.pool.query(`SELECT user_id, name, bank_account, bank_name, tiktok_url, youtube_url, instagram_url,
                phone, telegram, referral_code
           FROM user_profile`),
        exports.pool.query(`SELECT cs.user_id, cs.submitted_at::date::text AS day, COALESCE(SUM(cs.count), 0)::float8 AS n
         FROM commented_submission cs LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         WHERE cs.submitted_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
         GROUP BY cs.user_id, day ORDER BY day`, [resetAt]),
        exports.pool.query(`SELECT user_id, product FROM user_product`),
        exports.pool.query(`SELECT user_id, status FROM video_access`),
        exports.pool.query(`SELECT user_id, id, url, filename, size, paid, status, reject_reason, uploaded_at::text AS uploaded_at
         FROM video_submission ORDER BY uploaded_at DESC`),
        exports.pool.query(`SELECT r.id, r.user_id, r.message_id, r.body, r.created_at::text AS created_at, m.body AS to_message
         FROM message_reply r LEFT JOIN admin_message m ON m.id = r.message_id
         ORDER BY r.created_at DESC`),
        exports.pool.query(`SELECT user_id, id, platform, url, paid, submitted_at::text AS submitted_at
         FROM promo_link ORDER BY submitted_at DESC`),
    ])).map((r) => r.rows);
    // The global reset as a day, and each user's own override of it.
    const resetDay = new Date(resetAt).toISOString().slice(0, 10);
    const ownReset = new Map(userResets.map((r) => [r.user_id, r.day]));
    // When each user last did anything, for the "hide idle workers" filter on the
    // page. Its own cached query rather than derived from the counts above,
    // because those are scoped to the reset and this must not be.
    const lastWork = await getLastWorkByUser().catch(() => ({}));
    // How each user's pay divides between genres. Fetched here rather than in the
    // big Promise.all above because the rows below need it already resolved.
    const payWeights = await getPayGenreWeights(resetAt).catch(() => ({}));
    const byId = new Map();
    for (const u of users) {
        byId.set(u.id, {
            id: u.id,
            name: u.name ?? '',
            email: u.email,
            image: u.image,
            createdAt: u.created_at,
            product: null,
            profile: null,
            clicksByPlatform: {},
            clicksByGenre: {},
            totalClicks: 0,
            payClicksByGenre: payWeights[u.id]?.own ?? {},
            referralClicksByGenre: payWeights[u.id]?.referral ?? {},
            commentedByPlatform: {},
            totalCommented: 0,
            sampleUrls: {},
            loginDays: [],
            dailyClicks: [],
            dailyComments: [],
            // Whichever is later, and never before they existed: a rate over days
            // that predate the account is a rate over days nobody could have worked.
            countingFrom: [resetDay, ownReset.get(u.id) ?? '', (u.created_at ?? '').slice(0, 10)]
                .filter(Boolean)
                .sort()
                .pop(),
            screenshots: [],
            videoStatus: null,
            videoSubmissions: [],
            promoLinks: [],
            replies: [],
            validUntil: null,
            verifyFailed: false,
            blocked: false,
            blockReason: null,
            blockAuto: false,
            lastWorkAt: lastWork[u.id] ?? null,
            lastSnapshotDay: null,
            referralCode: null,
        });
    }
    // TikTok-verification validity (separate lightweight query so the big tuple
    // above stays untouched).
    const validity = await getAllUserValidity().catch(() => ({}));
    for (const [uid, v] of Object.entries(validity)) {
        const u = byId.get(uid);
        if (u) {
            u.validUntil = v.validUntil;
            // A row with a checked_at but no valid_until = a verification ran and did
            // NOT find the account.
            u.verifyFailed = !v.validUntil && !!v.checkedAt;
        }
    }
    // Most recent saved past-state per user (for the "past states" button label).
    const latestSnapshots = await getLatestSnapshotByUser().catch(() => ({}));
    for (const [uid, s] of Object.entries(latestSnapshots)) {
        const u = byId.get(uid);
        if (u)
            u.lastSnapshotDay = s.day;
    }
    // Blocked users (matched by sign-in email) + their reason.
    const blockedByEmail = await getBlockedByEmail().catch(() => new Map());
    if (blockedByEmail.size) {
        for (const u of Array.from(byId.values())) {
            const hit = u.email ? blockedByEmail.get(u.email.toLowerCase()) : undefined;
            if (hit) {
                u.blocked = true;
                u.blockReason = hit.reason;
                u.blockAuto = hit.auto;
            }
        }
    }
    for (const p of profiles) {
        const u = byId.get(p.user_id);
        if (u) {
            u.profile = {
                name: p.name,
                bank_account: p.bank_account,
                bank_name: p.bank_name ?? null,
                tiktok_url: p.tiktok_url,
                youtube_url: p.youtube_url,
                instagram_url: p.instagram_url,
                phone: p.phone ?? null,
                telegram: p.telegram ?? null,
            };
            u.referralCode = p.referral_code ?? null;
        }
    }
    for (const c of clicks) {
        const u = byId.get(c.user_id);
        if (u) {
            // ADDED, not assigned: the query now returns one row per product within
            // each platform, so a platform's total is the sum of its rows.
            u.clicksByPlatform[c.platform] = (u.clicksByPlatform[c.platform] ?? 0) + c.n;
            const g = config_1.PRODUCT_GENRE[c.product] ?? '(none)';
            u.clicksByGenre[g] = (u.clicksByGenre[g] ?? 0) + c.n;
            u.totalClicks += c.n;
        }
    }
    for (const d of daily) {
        const u = byId.get(d.user_id);
        if (u)
            u.dailyClicks.push({ day: d.day, count: d.n });
    }
    for (const d of dailyComments) {
        const u = byId.get(d.user_id);
        if (u)
            u.dailyComments.push({ day: d.day, count: d.n });
    }
    for (const pr of products) {
        const u = byId.get(pr.user_id);
        if (u)
            u.product = pr.product;
    }
    for (const va of videoAccess) {
        const u = byId.get(va.user_id);
        if (u)
            u.videoStatus = va.status;
    }
    for (const vs of videoSubs) {
        const u = byId.get(vs.user_id);
        if (u)
            u.videoSubmissions.push({
                id: Number(vs.id),
                url: vs.url,
                filename: vs.filename,
                size: Number(vs.size ?? 0),
                paid: vs.paid,
                status: vs.status ?? 'pending',
                reject_reason: vs.reject_reason ?? null,
                uploaded_at: vs.uploaded_at,
            });
    }
    for (const pl of promoLinkRows) {
        const u = byId.get(pl.user_id);
        if (u)
            u.promoLinks.push({
                id: Number(pl.id),
                platform: pl.platform,
                url: pl.url,
                paid: pl.paid,
                submitted_at: pl.submitted_at,
            });
    }
    for (const rp of replies) {
        const u = byId.get(rp.user_id);
        if (u)
            u.replies.push({
                id: Number(rp.id),
                messageId: Number(rp.message_id),
                body: rp.body,
                created_at: rp.created_at,
                toMessage: rp.to_message,
            });
    }
    for (const l of logins) {
        const u = byId.get(l.user_id);
        if (u)
            u.loginDays.push(l.day);
    }
    for (const c of commented) {
        const u = byId.get(c.user_id);
        if (u) {
            u.commentedByPlatform[c.platform] = c.n;
            u.totalCommented += c.n;
        }
    }
    for (const s of samples) {
        const u = byId.get(s.user_id);
        if (u)
            ((_a = u.sampleUrls)[_b = s.platform] ?? (_a[_b] = [])).push(s.sample_url);
    }
    for (const s of shots) {
        const u = byId.get(s.user_id);
        if (u)
            u.screenshots.push({ platform: s.platform, url: s.blob_url, uploaded_at: s.uploaded_at });
    }
    const aggregates = await getClickAggregates(resetAt, genreProducts).catch(() => ({
        clicksByProduct: {},
        dailyClicks: [],
        dailyClicksByProduct: {},
        dailyClicksByPlatform: {},
        dailyTiktokLinks: [],
        dailyTiktokLinksByProduct: {},
    }));
    const autoUpdates = await getAutoUpdateTimes().catch(() => null);
    const payDays = await getRecentPayDays(10).catch(() => []);
    const dailySignups = await getDailySignups(exports.ADMIN_DAILY_CLICK_DAYS).catch(() => []);
    return { resetAt: resetAt.toISOString(), users: Array.from(byId.values()), ...aggregates, autoUpdates, payDays, dailySignups };
}
/**
 * New accounts per calendar day for the last `days` days, zero-filled, oldest
 * first — the same days, on the same database clock, as the daily-clicks table.
 * Every account counts, whatever happened to it since (blocked ones included).
 */
async function getDailySignups(days) {
    await ensureUserProfileTable();
    const { rows } = await exports.pool.query(`SELECT d::date::text AS day,
            COUNT(u.id)::int AS n,
            array_agg(COALESCE(NULLIF(p.name, ''), NULLIF(u.name, ''), u.email) ORDER BY u."createdAt")
              FILTER (WHERE u.id IS NOT NULL) AS names
       FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, '1 day') d
       LEFT JOIN "user" u ON u."createdAt"::date = d::date
       LEFT JOIN user_profile p ON p.user_id = u.id
      GROUP BY 1 ORDER BY 1`, [Math.max(1, days)]);
    return rows.map((r) => ({ day: r.day, count: r.n, names: r.names ?? [] }));
}
// ── THE SAME READS, FOR A HANDFUL OF URLS ───────────────────────────────────
// The admin Links page used to load each of these tables whole (a 135 MB title
// table, a million-row click count…) to show one window of rows. These read only
// the rows asked for - one indexed lookup per table - so the page can fill in a
// window's columns without the whole table (lib/adminLinks hydrateAdminLinks).
async function getClickCountsForUrls(urls) {
    var _a;
    if (urls.length === 0)
        return {};
    await Promise.all([ensureClickedTable(), ensureAdminTables()]);
    const { rows } = await exports.pool.query(`SELECT cl.product, cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.product IS NOT NULL
        AND cl.url = ANY($2::text[])
        AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
      GROUP BY cl.product, cl.url`, [config_1.CLICK_EXCLUDED_EMAILS, urls]);
    const out = {};
    for (const r of rows)
        (out[_a = r.product] ?? (out[_a] = {}))[r.url] = r.n;
    return out;
}
async function getLinkTitlesForUrls(urls) {
    if (urls.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, title FROM link_title WHERE url = ANY($1::text[])', [urls]);
    const out = {};
    for (const r of rows)
        if (r.title && !(0, titleFilter_1.isGenericTitle)(r.title))
            out[r.url] = r.title;
    return out;
}
async function getProductCommentCountsForUrls(urls) {
    var _a;
    if (urls.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query(`SELECT url, product, COUNT(*)::int AS n FROM link_product_comment
      WHERE url = ANY($1::text[]) GROUP BY url, product`, [urls]);
    const out = {};
    for (const r of rows)
        (out[_a = r.url] ?? (out[_a] = {}))[r.product] = r.n;
    return out;
}
async function getScanCoverageForUrls(urls) {
    if (urls.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, read_count, total_count, complete FROM link_comment_scan WHERE url = ANY($1::text[])', [urls]);
    const out = {};
    for (const r of rows)
        out[r.url] = { read: r.read_count, total: r.total_count, complete: r.complete };
    return out;
}
async function getLinkStatsForUrls(urls) {
    if (urls.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT url, heart_count, view_count, is_photo, fetched_at FROM link_stat WHERE url = ANY($1::text[])', [urls]);
    const out = {};
    for (const r of rows)
        out[r.url] = linkStatOf(r);
    return out;
}
async function getChannelBiosForHandles(handles) {
    if (handles.length === 0)
        return {};
    await ensureClickedTable();
    const { rows } = await exports.pool.query('SELECT handle, bio FROM channel_bio WHERE handle = ANY($1::text[])', [handles]);
    const out = {};
    for (const r of rows)
        out[r.handle] = r.bio;
    return out;
}
/** Which of these URLs the ratio rule retires (empty when the rule is off). */
async function getRatioRetiredAmong(links) {
    if (links.length === 0)
        return new Set();
    const { shared, byGenre } = await getOurRatioRules();
    // Each link is held to ITS genre's rule: group by rule, one query per distinct rule.
    const groups = new Map();
    for (const l of links) {
        const rule = byGenre[l.genre] ?? shared;
        if (!(rule.pct > 0))
            continue;
        const k = `${rule.pct}:${rule.min}`;
        const g = groups.get(k) ?? { rule, urls: [] };
        g.urls.push(l.url);
        groups.set(k, g);
    }
    const out = new Set();
    if (groups.size === 0)
        return out;
    await ensureClickedTable();
    for (const { rule, urls } of Array.from(groups.values())) {
        const { rows } = await exports.pool.query(`SELECT s.url FROM link_comment_scan s
         LEFT JOIN ${PENDING_SERVED_SQL} ON p.url = s.url
        WHERE s.url = ANY($3::text[]) AND s.our_count + COALESCE(p.n, 0) > 0
          AND (s.our_count + COALESCE(p.n, 0)) * 100.0
              >= $1 * (GREATEST(COALESCE(s.total_count, 0), s.read_count, s.our_count, 1) + COALESCE(p.n, 0))
          AND s.our_count + COALESCE(p.n, 0) >= $2`, [rule.pct, rule.min, urls]);
        for (const r of rows)
            out.add(r.url);
    }
    return out;
}
