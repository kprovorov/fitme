import type { Node, Root, RootContentMap } from "mdast";
import type { ReactElement, ReactNode } from "react";
import type { ImageStyle, StyleProp, TextStyle, ViewStyle } from "react-native";

// Style types
type NamedStyle = StyleProp<ViewStyle | TextStyle | ImageStyle>;

export type StyleMap = Record<string, NamedStyle>;

// Utility types
type ExpandUnion<T> = T extends infer U ? U : never;

type Prettify<T> = { [K in keyof T]: T[K] };

// Node types
type BaseNodeKeys = {
  [K in keyof RootContentMap]: RootContentMap[K] extends Node ? K : never;
}[keyof RootContentMap];

export type ValidNodeKey = ExpandUnion<BaseNodeKeys | "unknown" | "root">;

export type NodeTypeMap = Prettify<
  {
    [K in BaseNodeKeys]: RootContentMap[K];
  } & {
    unknown: Node;
    root: Root;
  }
>;

// Context the renderer passes to link, listItem and table node render rules
export interface RenderExtras {
  cellIndex?: number;
  customListStyleType?: ReactElement | false | null;
  index?: number;
  isHeader?: boolean;
  listStyleType?: string;
  onPress?: (url: string) => void;
  ordered?: boolean;
  rowIndex?: number;
  start?: number;
}

// Render function types
export type RenderFunction<K extends ValidNodeKey = ValidNodeKey> = (params: {
  node: NodeTypeMap[K];
  styles: StyleMap;
  children: ReactNode[];
  parentStack: Node[];
  extras?: RenderExtras;
}) => ReactNode;

export type RenderRules = {
  [K in ValidNodeKey]?: RenderFunction<K>;
};

export type ListBulletStyle = "disc" | "dash";

export interface ASTRendererOptions {
  customBulletElement?: ReactElement | null;
  debug?: boolean;
  listBulletStyle?: ListBulletStyle;
  mergeStyle?: boolean;
  onLinkPress?: (url: string) => void;
  renderRules?: RenderRules;
  styles?: StyleMap | null;
}

export interface MarkdownProps extends ASTRendererOptions {
  markdown: string;
  state?: TextState;
}

/**
 * How far a text is: still being written, so it ends with the cursor; stopped
 * midway, so what it left open is closed; or done, drawn as it is.
 */
export type TextState = "done" | "stopped" | "writing";

/** The writing cursor, which no Markdown stands for. */
interface Cursor extends Node {
  type: "cursor";
}

// Extend mdast Node to include key property, and its texts to hold the cursor
declare module "mdast" {
  interface PhrasingContentMap {
    cursor: Cursor;
  }

  interface RootContentMap {
    cursor: Cursor;
  }

  interface Node {
    key?: string;
  }
}
