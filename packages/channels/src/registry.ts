import type { ChannelType } from "@sendseal/shared";
import type { ChannelAdapter } from "./types.js";

/** Alle verfügbaren Adapter; neue Kanäle werden hier registriert. */
const adapters: Partial<Record<ChannelType, ChannelAdapter<unknown>>> = {};

export function registerAdapter<C>(adapter: ChannelAdapter<C>): void {
  adapters[adapter.type] = adapter as ChannelAdapter<unknown>;
}

export function getAdapter(type: ChannelType): ChannelAdapter<unknown> | undefined {
  return adapters[type];
}

export function availableChannelTypes(): ChannelType[] {
  return Object.keys(adapters) as ChannelType[];
}
