// The data-access layer: the only place that queries household data. See
// "Data access" in AGENTS.md.
import "server-only";

export { ForbiddenError, requireOwner, type HouseholdContext, type Role } from "./context";
export {
  AlreadyInHouseholdError,
  createHousehold,
  deleteAccount,
  deleteAccountWithoutHousehold,
  deleteHousehold,
  getDeparture,
  getHousehold,
  getMembership,
  householdCounts,
  householdName,
  leaveHousehold,
  listMembers,
  removeMember,
  renameHousehold,
  setRole,
  type Membership,
} from "./households";
export { requireHousehold } from "./session";
export { reserveImports, type Reservation } from "./import-limits";
export { withinRateLimit } from "./rate-limits";
export {
  KEY_NAME_MAX,
  MAX_ACCESS_KEYS,
  accessKeyName,
  callerForAccessKey,
  createAccessKey,
  listAccessKeys,
  removeAccessKey,
  type Caller,
} from "./access-keys";
export {
  ACCESS_LASTS_MS,
  callerForAppToken,
  createAppCode,
  exchangeAppCode,
  refreshAppTokens,
  type AppTokens,
} from "./connected-apps";
export { listConnections, removeConnection, type Connection } from "./connections";
export {
  INVITE_DAYS,
  acceptInvite,
  createInvite,
  getInvite,
  listInvites,
  revokeInvite,
  type AcceptResult,
  type InvitePreview,
  type InviteStatus,
  type Invitee,
} from "./invites";
export {
  getRecipeHousehold,
  markCooked,
  setFavourite,
  setNotes,
  setRating,
  unmarkCooked,
  type RecipeHousehold,
} from "./recipe-household";
export {
  PHOTO_UPLOAD_MINUTES,
  addRecipePhoto,
  createPhotoUpload,
  getRecipePhoto,
  openRecipePhoto,
  photoUploadGrant,
  photosAvailable,
  removeRecipePhoto,
  saveRecipePhoto,
  startRecipePhoto,
  claimPhotoUpload,
  type PhotoUploadGrant,
} from "./recipe-photos";
export { tidyPhotos } from "./photo-tidy";
export { addRecipe, updateRecipe, deleteRecipe, getRecipe, getRecipeBySlug, getRecipesBySlugs, listRecipeFiles, listRecipes, saveRecipe } from "./recipes";
export {
  addEntry,
  addLeftovers,
  addMeals,
  availableLeftovers,
  copyPlan,
  createPlan,
  deletePlan,
  getPlan,
  listPlans,
  moveEntry,
  nextPlan,
  removeEntry,
  setCookServings,
  setEntryPortions,
  updatePlan,
  recipePlanUses,
  type AvailableLeftovers,
  type LeftoversMeal,
  type LeftoversSource,
  type Plan,
  type PlanEntry,
  type PlanSummary,
  type PlanUse,
} from "./plans";
export {
  addFromFreezer,
  addToFreezer,
  availableFromFreezer,
  freezeLeftovers,
  listFreezer,
  recipeFrozenServings,
  removeFromFreezer,
  setFreezerCount,
  unfreezeLeftovers,
  type AvailableFromFreezer,
  type FreezerItem,
  type FreezerMeal,
} from "./freezer";
export { getShoppingList, setShoppingTick } from "./shopping";
export {
  addWeeklyItems,
  hasWeeklyShop,
  hideWeeklyPrompt,
  listWeeklyItems,
  removeWeeklyItem,
  restoreWeeklyItem,
  setWeeklySkip,
  updateWeeklyItem,
  type AddedWeekly,
} from "./weekly-shop";
