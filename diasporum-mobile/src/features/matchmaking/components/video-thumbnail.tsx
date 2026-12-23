/** First frame of a profile video with a play mark; a plain tile until it loads. */
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { createVideoPlayer, type VideoThumbnail as Frame } from "expo-video";
import { Ionicons } from "@expo/vector-icons";

import { blackAlpha, StaticColors } from "@/constants/theme";

export function VideoThumbnail({
  uri,
  label,
  playSize = 26,
}: {
  uri: string;
  /** Left out inside a button that already names the video. */
  label?: string;
  playSize?: number;
}) {
  const [frame, setFrame] = useState<Frame | null>(null);
  useEffect(() => {
    let live = true;
    const player = createVideoPlayer(uri);
    player
      .generateThumbnailsAsync([0], { maxWidth: 480, maxHeight: 480 })
      .then((frames) => {
        if (live) setFrame(frames[0] ?? null);
      })
      .catch(() => {
        // The dark tile with the play mark still says "video".
      })
      .finally(() => player.release());
    return () => {
      live = false;
    };
  }, [uri]);
  return (
    <View style={styles.tile} accessible={Boolean(label)} accessibilityLabel={label}>
      {frame ? (
        <Image source={frame} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : null}
      <View
        style={[
          styles.play,
          { width: playSize, height: playSize, borderRadius: playSize / 2 },
        ]}
      >
        <Ionicons name="play" size={playSize * 0.55} color={StaticColors.white} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: blackAlpha(0.82),
  },
  play: {
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 2,
    backgroundColor: blackAlpha(0.5),
    borderWidth: 1.5,
    borderColor: StaticColors.white,
  },
});
