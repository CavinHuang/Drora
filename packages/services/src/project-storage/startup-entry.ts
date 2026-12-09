export {
  prepareTasksIndexStorage,
  verifyTasksIndexStorageIntegrity,
} from "#src/project-storage/startup.js";
export { hasTasksIndexWalFrames } from "#src/project-storage/startup-integrity.js";
export { markTasksStoragePrepared } from "#src/session/tasksDatabase/prepared.js";
export { getTasksIndexDatabasePath } from "#src/paths.js";
export { resolveDefaultDroraAgentCommand } from "#src/drora-agent/droraAgentProcessManager.js";
export { resolveDroraAgentSpawnCwd } from "#src/drora-agent/droraAgentSpawnCwd.js";

export {
  createSettingService,
  verifyConfiguredDataDirectoryMigrationOnStartup,
} from "#src/setting/settingService.js";
