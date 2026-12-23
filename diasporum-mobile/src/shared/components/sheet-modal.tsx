/**
 * SheetModal — React Native's Modal for bottom sheets, respecting Reduce
 * Motion: a `slide` presentation becomes a `fade` while the setting is on.
 * Every other prop passes straight through.
 */
import React from "react";
import { Modal, type ModalProps } from "react-native";

import { useReduceMotion } from "@/hooks/use-reduce-motion";

export function SheetModal({ animationType, ...props }: ModalProps) {
  const reduce = useReduceMotion();
  return (
    <Modal
      {...props}
      animationType={reduce && animationType === "slide" ? "fade" : animationType}
    />
  );
}
