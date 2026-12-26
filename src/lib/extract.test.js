import { describe, expect, it } from "vitest";
import {
  availableTargets,
  defaultExtractSettings,
  inspectMediaLink,
  normalizeYouTubeFormat,
  parseMediaLinks,
  qualityChoices,
  sourceSummary,
} from "@/lib/extract";
import { audioArguments, trackInfo } from "@/lib/extractEngine";

function format(data) {
  return normalizeYouTubeFormat({
    itag: data.itag,
    mime_type: data.mime,
    has_video: data.video,
    has_audio: data.audio,
    height: data.height,
    fps: data.fps,
    bitrate: data.bitrate,
    content_length: data.bytes,
    approx_duration_ms: 60_000,
    is_original: true,
  });
}

const media = {
  formats: [
    format({ itag: 401, mime: 'video/mp4; codecs="av01.0.12M.08"', video: true, audio: false, height: 2160, fps: 30, bitrate: 8_000_000, bytes: 60_000_000 }),
    format({ itag: 137, mime: 'video/mp4; codecs="avc1.640028"', video: true, audio: false, height: 1080, fps: 30, bitrate: 4_000_000, bytes: 30_000_000 }),
    format({ itag: 248, mime: 'video/webm; codecs="vp9"', video: true, audio: false, height: 1080, fps: 30, bitrate: 2_000_000, bytes: 15_000_000 }),
    format({ itag: 140, mime: 'audio/mp4; codecs="mp4a.40.2"', video: false, audio: true, bitrate: 129_000, bytes: 1_000_000 }),
    format({ itag: 251, mime: 'audio/webm; codecs="opus"', video: false, audio: true, bitrate: 145_000, bytes: 1_100_000 }),
  ],
};

describe("extract link inspection", () => {
  it("recognizes YouTube watch, short, and short-domain URLs", () => {
    expect(inspectMediaLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ").source.videoId).toBe("dQw4w9WgXcQ");
    expect(inspectMediaLink("https://youtube.com/shorts/dQw4w9WgXcQ").state).toBe("supported");
    expect(inspectMediaLink("https://youtu.be/dQw4w9WgXcQ?t=3").state).toBe("supported");
  });

  it("accepts connected social providers but rejects arbitrary URLs", () => {
    expect(inspectMediaLink("https://www.instagram.com/reel/example/").state).toBe("supported");
    expect(inspectMediaLink("https://www.tiktok.com/@creator/video/123").source.id).toBe("tiktok");
    expect(inspectMediaLink("https://www.facebook.com/watch/?v=123").source.id).toBe("facebook");
    expect(inspectMediaLink("https://example.com/video").state).toBe("unsupported");
    expect(inspectMediaLink("example.com/video").state).toBe("invalid");
  });
});

describe("pasting many links", () => {
  it("finds every link in a messy paste and drops duplicates", () => {
    const text = "first https://youtu.be/dQw4w9WgXcQ, then youtube.com/watch?v=kJQP7kiw5Fk&t=4\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQhttps://music.youtube.com/watch?v=9bZkp7q19f0 (https://www.tiktok.com/@a/video/1)";
    const { sources, rejected } = parseMediaLinks(text);
    expect(sources.map((source) => source.videoId || source.id)).toEqual(["dQw4w9WgXcQ", "kJQP7kiw5Fk", "9bZkp7q19f0", "tiktok"]);
    expect(rejected).toEqual([]);
  });

  it("explains links it cannot use", () => {
    expect(parseMediaLinks("https://www.youtube.com/playlist?list=PL123").rejected[0]).toContain("Playlists");
    expect(parseMediaLinks("just words")).toEqual({ sources: [], rejected: [] });
  });
});

describe("names and tags", () => {
  const youtube = { id: "youtube" };
  it("cleans upload noise but keeps what identifies the track", () => {
    expect(trackInfo({ provider: youtube, author: "Rick Astley", title: "Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)" }))
      .toEqual({ artist: "Rick Astley", title: "Never Gonna Give You Up", name: "Rick Astley - Never Gonna Give You Up" });
    expect(trackInfo({ provider: youtube, author: "Daft Punk - Topic", title: "One More Time" }).name).toBe("Daft Punk - One More Time");
    expect(trackInfo({ provider: youtube, author: "x", title: "A - B (Live at Wembley) [Remix]" }).title).toBe("B (Live at Wembley) [Remix]");
  });

  it("copies the sound when source and target share a codec", () => {
    const line = (options) => audioArguments(options)(["in", "cover"], "out").join(" ");
    expect(line({ target: "m4a", sourceCodec: "AAC" })).toContain("-c:a copy");
    expect(line({ target: "opus", sourceCodec: "Opus" })).toContain("-c:a copy");
    expect(line({ target: "mp3", sourceCodec: "Opus", hasCover: true })).toContain("attached_pic");
    expect(line({ target: "wav", hasCover: true })).not.toContain("attached_pic");
  });
});

describe("extract source formats", () => {
  it("normalizes real container, codec, dimensions, and size fields", () => {
    const normalized = media.formats[0];
    expect(normalized).toMatchObject({ container: "mp4", videoCodecLabel: "AV1", height: 2160, fps: 30, bytes: 60_000_000 });
  });

  it("exposes only output families present in the source", () => {
    expect(availableTargets(media).map((target) => target.value)).toEqual(["mp3", "m4a", "opus", "flac", "wav", "mp4", "webm"]);
    const withoutWebm = { formats: media.formats.filter((entry) => entry.container !== "webm") };
    expect(availableTargets(withoutWebm).map((target) => target.value)).toEqual(["mp3", "m4a", "flac", "wav", "mp4"]);
  });

  it("defaults to the highest actual quality instead of a hard-coded preset", () => {
    const choices = qualityChoices(media, "mp4");
    expect(choices[0].label).toContain("2160p");
    expect(defaultExtractSettings(media, "mp4").formatId).toBe("401");
    expect(sourceSummary(media).video).toContain("2160p");
  });

  it("takes the sound out of the video when there is no separate track", () => {
    const muxed = { formats: [format({ itag: 18, mime: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"', video: true, audio: true, height: 360, bitrate: 500_000, bytes: 9_000_000 })] };
    expect(availableTargets(muxed).map((target) => target.value)).toEqual(["mp3", "m4a", "flac", "wav", "mp4"]);
    expect(defaultExtractSettings(muxed, "mp3").formatId).toBe("18");
    expect(defaultExtractSettings(muxed, "opus").target).toBe("m4a");
  });
});
