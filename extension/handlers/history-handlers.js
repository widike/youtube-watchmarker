import { logger } from "../shared/logger.js";
import { History } from "../sources/bg-history.js";

export const handleHistorySynchronize = async (request) => {
  const { intTimestamp = 0, skipExisting = false } = request;

  return History.synchronize(intTimestamp, skipExisting, (progress) => {
    logger.debug("History sync progress:", progress);
  });
};
