/** Rows of the dating profile editor: tap one to change its answer in a sheet. */
import React, { useState } from "react";

import type { FormInputProps } from "@/shared/components/form-input";
import { OptionSheet } from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import type { Choice } from "../types/matchmaking-options";
import type { ReferenceOption } from "../types/matchmaking-types";
import { DatingInput, DatingRow } from "./dating-kit";

type RowIcon = React.ComponentProps<typeof DatingRow>["icon"];

const EMPTY = "Not set";

export function ChoiceRow({
  icon,
  label,
  title = label,
  options,
  value,
  onChange,
  required = false,
  searchable,
}: {
  icon: RowIcon;
  label: string;
  /** Sheet title, when the row label is shortened. */
  title?: string;
  options: (Choice | ReferenceOption)[];
  value: string | null;
  onChange: (value: string | null) => void;
  required?: boolean;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const choices = options.map((option) => ({
    id: "value" in option ? option.value : option.id,
    label: option.label,
  }));
  return (
    <>
      <DatingRow
        icon={icon}
        title={label}
        value={choices.find((choice) => choice.id === value)?.label ?? EMPTY}
        onPress={() => setOpen(true)}
      />
      <OptionSheet
        visible={open}
        title={title}
        options={choices}
        value={value}
        onSelect={onChange}
        clearLabel={required ? undefined : "Not specified"}
        searchable={searchable}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export function TextRow({
  icon,
  label,
  value,
  ...input
}: { icon: RowIcon; value: string } & Omit<FormInputProps, "value">) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <DatingRow
        icon={icon}
        title={label}
        value={value.trim() || EMPTY}
        onPress={() => setOpen(true)}
      />
      <Sheet
        visible={open}
        title={label}
        onClose={close}
        footer={
          <PrimaryButton
            label="Done"
            onPress={close}
            disabled={!!input.error}
          />
        }
      >
        <DatingInput
          {...input}
          label={label}
          value={value}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => {
            if (!input.error) close();
          }}
        />
      </Sheet>
    </>
  );
}
