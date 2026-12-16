import { Portal } from "@useago/sdk";
import type { Portal as NativePortal } from "@useago/sdk/native";
import { Markdown, useAgoClient } from "@useago/sdk/react";

const portal: Portal = useAgoClient().portal;
const nativePortal: NativePortal = portal;
void nativePortal.getKnowledgeHome();
void Markdown({ content: "Help", components: { a: ({ href }) => href } });
// @ts-expect-error The package exposes a type, not a Portal constructor.
void Portal;
