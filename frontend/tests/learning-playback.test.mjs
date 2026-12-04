import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPlaybackTime, learningPlayback, playbackEmbedUrl, playbackRecorder, resumePlaybackPosition,
} from "../src/services/learningPlayback.mjs";

const videoId = "JP7ITIXGpHk";
const youtube = { provider: "youtube", url: `https://www.youtube.com/watch?v=${videoId}`, approved: true };
const html5 = { provider: "html5", url: "https://media.example.org/lecture.mp4", approved: true };

test("playback selects approved providers and keeps the external-only choice", () => {
  assert.deepEqual(learningPlayback({ playback: youtube }), { provider: "youtube", id: videoId });
  assert.equal(learningPlayback({ playback: { ...youtube, approved: false } }), null);
  assert.equal(learningPlayback({ playback: { ...youtube, url: youtube.url.replace(".com", ".example.org") } }), null);
  assert.equal(learningPlayback({ playback: null, embeddable: true, video_id: videoId }), null);
  assert.deepEqual(learningPlayback({ embeddable: true, video_id: videoId }), { provider: "youtube", id: videoId });

  const vimeo = { provider: "vimeo", url: "https://vimeo.com/123456", approved: true };
  assert.deepEqual(learningPlayback({ playback: vimeo }), { provider: "vimeo", id: "123456" });
  assert.equal(learningPlayback({ playback: { ...vimeo, url: vimeo.url + "?h=private" } }), null);
  assert.equal(learningPlayback({ playback: { ...html5, url: "https://127.0.0.1/clip.mp4" } }), null);
  assert.equal(learningPlayback({ playback: { ...html5, url: html5.url + "?token=sample" } }), null);
  const captions = { captions_url: "https://media.example.org/en.vtt", captions_language: "en" };
  assert.deepEqual(learningPlayback({ playback: { ...html5, ...captions } }), {
    provider: "html5", url: html5.url, captions: { url: captions.captions_url, language: "en" },
  });
  assert.equal(learningPlayback({ playback: { ...html5, ...captions, captions_url: "https://alt.example.org/en.vtt" } }).captions, null);
});

test("embedded provider URLs stay on official hosts and resume away from the end", () => {
  const origin = "https://learning.example.org";
  const frame = new URL(playbackEmbedUrl({ provider: "youtube", id: videoId }, 62.43, origin));
  assert.equal(frame.hostname, "www.youtube-nocookie.com");
  assert.equal(frame.pathname, `/embed/${videoId}`);
  assert.equal(frame.searchParams.get("start"), "62");
  assert.equal(frame.searchParams.get("origin"), origin);
  assert.equal(playbackEmbedUrl({ provider: "vimeo", id: "123456" }, 0, origin), "https://player.vimeo.com/video/123456?dnt=1");
  assert.equal(resumePlaybackPosition({ position_seconds: 62.43, duration_seconds: 80 }), 62.43);
  assert.equal(resumePlaybackPosition({ position_seconds: 78, duration_seconds: 80 }), 0);
  assert.equal(formatPlaybackTime(3662.43), "1:01:02");
});

test("playback recorder throttles samples and retains a queued pause while saving", async () => {
  let elapsed = 0;
  let release;
  const writes = [];
  const recorder = playbackRecorder((sample) => {
    writes.push(sample);
    if (writes.length === 1) return new Promise((resolve) => { release = resolve; });
  }, { now: () => elapsed });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  recorder.report(3, 200);
  await settle();
  assert.equal(writes.length, 1);
  elapsed = 5000;
  recorder.report(8, 200);
  recorder.report(9, 200, { immediate: true });
  assert.equal(writes.length, 1);
  release();
  await settle();
  assert.equal(writes[1].position_seconds, 9);
  elapsed = 9000;
  recorder.report(11, 200);
  await settle();
  assert.equal(writes.length, 2);
  elapsed = 20000;
  recorder.report(18, 200);
  await settle();
  assert.equal(writes[2].position_seconds, 18);
  recorder.flush();
  await settle();
  assert.equal(writes.length, 3);
});
