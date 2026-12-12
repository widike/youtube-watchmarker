import { durationBackfill } from "../background/duration-runtime.js";

export const handleDurationStatus = async () => ({
  backfill: await durationBackfill.status(),
});
export const handleDurationControl = async (request) => ({
  backfill: await durationBackfill.control(request),
});
