import {
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  MAX_LAUNCH_COMMAND_TOKENS,
  MAX_LAUNCH_ENV_ENTRIES,
  MAX_LAUNCH_ENV_VAL_LEN,
  MAX_LAUNCH_REQ_PARAM_VAL_LEN,
  MAX_LAUNCH_REQUEST_PARAMS,
  MAX_LAUNCH_STARTUP_ARGS,
  MAX_LAUNCH_TOKEN_LEN,
  parseStrictLaunchConfig,
  type LaunchConfig,
  type LaunchTuning,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningSource,
} from "../_shared/contracts/launch-config.ts";

export {
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  MAX_LAUNCH_COMMAND_TOKENS,
  MAX_LAUNCH_ENV_ENTRIES,
  MAX_LAUNCH_ENV_VAL_LEN,
  MAX_LAUNCH_REQ_PARAM_VAL_LEN,
  MAX_LAUNCH_REQUEST_PARAMS,
  MAX_LAUNCH_STARTUP_ARGS,
  MAX_LAUNCH_TOKEN_LEN,
  type LaunchConfig,
  type LaunchTuning,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningSource,
};

export function parseLaunchConfig(obj: Record<string, unknown>): LaunchConfig | null {
  return parseStrictLaunchConfig(obj.launch_config);
}
