"use strict";

(() => {
  const watchmarker = globalThis.YouTubeWatchmarkerContent;
  const MAX_BUCKETS = 20;
  const MINUTE = 60_000;
  watchmarker.MINIMUM_WATCH_MILLISECONDS = MINUTE;

  class WatchTimeTracker {
    constructor(client, clock = () => Date.now()) {
      this.client = client;
      this.clock = clock;
      this.pending = new Map();
      this.snapshots = new Map();
      this.lastFlush = 0;
    }

    observe(player, type, session, beforeFlush) {
      const now = this.clock();
      const wasQualified = session.watchedMilliseconds >= MINUTE;
      const previous = this.previous;
      const rate = Number(player.playbackRate) || 1;
      if (
        previous?.player === player &&
        previous.session.sessionId === session.sessionId &&
        previous.playing
      ) {
        const elapsed = now - previous.at;
        const media =
          ((player.currentTime - previous.media) * 1000) / previous.rate;
        // Large jumps are seeks/sleep, not playback. Never count a video's
        // duration or its currentTime as accumulated time watched.
        if (
          !player.seeking &&
          type !== "seeking" &&
          elapsed > 0 &&
          elapsed <= 15_000 &&
          media > 0 &&
          media <= elapsed + 750
        ) {
          this.add(
            previous.session,
            previous.at,
            now,
            Math.min(elapsed, media),
            {
              from: previous.media,
              to: player.currentTime,
              durationSeconds: player.duration,
            },
          );
        }
      }
      this.previous = {
        player,
        session,
        at: now,
        media: player.currentTime,
        rate,
        playing:
          !player.paused &&
          !player.ended &&
          !player.seeking &&
          player.readyState >= 3 &&
          !["pause", "waiting", "seeking", "ended", "emptied"].includes(type),
      };
      if (
        (!wasQualified && session.watchedMilliseconds >= MINUTE) ||
        now - this.lastFlush >= 15_000 ||
        ["pause", "waiting", "seeking", "ended", "emptied"].includes(type)
      ) {
        beforeFlush?.();
        void this.flush();
      }
    }

    add(session, from, to, milliseconds, media) {
      session.eventWatchedAt ??= from;
      session.watchedMilliseconds =
        (session.watchedMilliseconds || 0) + milliseconds;
      const span = to - from;
      for (let start = from; start < to; ) {
        const minute = Math.floor(start / MINUTE) * MINUTE;
        const end = Math.min(to, minute + MINUTE);
        const key = `${session.sessionId}:${minute}`;
        const snapshot = this.snapshots.get(key) || {
          session,
          minute,
          milliseconds: 0,
          from: start,
          to: end,
        };
        snapshot.milliseconds += (milliseconds * (end - start)) / span;
        if (
          media &&
          Number.isFinite(media.durationSeconds) &&
          media.durationSeconds > 0
        ) {
          snapshot.durationSeconds = media.durationSeconds;
          snapshot.mediaRanges ||= [];
          const range = [
            media.from + ((media.to - media.from) * (start - from)) / span,
            media.from + ((media.to - media.from) * (end - from)) / span,
          ].map((value) => Math.max(0, Math.min(media.durationSeconds, value)));
          const last = snapshot.mediaRanges.at(-1);
          if (last && Math.abs(last[1] - range[0]) < 0.01) last[1] = range[1];
          else if (range[1] > range[0]) snapshot.mediaRanges.push(range);
        }
        snapshot.to = end;
        this.snapshots.set(key, snapshot);
        this.pending.set(key, snapshot);
        start = end;
      }
    }

    reset(discardUnqualified = false) {
      this.previous = null;
      // Ads interrupt the meter, but only leaving/replaying ends the playback.
      if (discardUnqualified) {
        for (const [key, { session }] of this.snapshots) {
          session.closed = true;
          if (
            session.watchedMilliseconds >= MINUTE &&
            !session.recordingDisabled
          )
            continue;
          this.snapshots.delete(key);
          this.pending.delete(key);
        }
      }
      void this.flush();
    }

    async sendPending() {
      const groups = new Map();
      for (const [key, snapshot] of this.pending) {
        const { session } = snapshot;
        if (
          session.recordingDisabled ||
          !(session.watchedMilliseconds >= MINUTE)
        )
          continue;
        if (snapshot.milliseconds < 1) {
          this.pending.delete(key);
          continue;
        }
        if (!groups.has(session)) groups.set(session, []);
        groups.get(session).push(key);
      }
      for (const [session, keys] of groups) {
        for (let i = 0; i < keys.length; i += MAX_BUCKETS) {
          const batch = keys.slice(i, i + MAX_BUCKETS);
          // Copy coverage only at send time. New samples can extend the same
          // range while the worker is committing this batch.
          const buckets = batch.map((key) => {
            const { session: _session, ...bucket } = this.pending.get(key);
            bucket.milliseconds = Math.floor(bucket.milliseconds);
            if (bucket.mediaRanges)
              bucket.mediaRanges = bucket.mediaRanges.map((range) => [
                ...range,
              ]);
            return bucket;
          });
          const { settingsRevision } = session;
          const reasons = [...(session.reasons || [])];
          const response = await this.client.send({
            action: "youtube-watch-time",
            videoId: session.videoId,
            sessionId: session.sessionId,
            watchedMilliseconds: session.watchedMilliseconds,
            eventWatchedAt: session.eventWatchedAt,
            reasons,
            title: session.title,
            buckets,
          });
          if (!response?.success) return;
          session.recordingDisabled =
            response.recordingDisabled === true &&
            session.settingsRevision === settingsRevision &&
            reasons.length === (session.reasons?.size || 0);
          if (response.recordingDisabled) {
            if (session.closed && session.recordingDisabled)
              for (const [key, snapshot] of this.pending)
                if (snapshot.session === session) this.pending.delete(key);
            break;
          }
          for (const [index, key] of batch.entries()) {
            if (this.pending.get(key)?.to === buckets[index].to)
              this.pending.delete(key);
          }
        }
      }
    }

    flush() {
      if (this.sending) this.flushRequested = true;
      else this.sending = this.drain();
      return this.sending;
    }

    async drain() {
      try {
        do {
          this.flushRequested = false;
          this.lastFlush = this.clock();
          try {
            await this.sendPending();
          } catch {
            // Keep cumulative snapshots for the next flush to retry.
          }
        } while (this.flushRequested);
      } finally {
        // An acknowledgement can arrive before a sample that still starts in
        // the previous minute. Keep its cumulative total until sampling passes it.
        const nextSampleStart = this.previous?.at ?? this.clock();
        for (const [key, { minute }] of this.snapshots) {
          if (minute + MINUTE <= nextSampleStart && !this.pending.has(key))
            this.snapshots.delete(key);
        }
        this.sending = null;
      }
    }
  }
  watchmarker.WatchTimeTracker = WatchTimeTracker;
})();
