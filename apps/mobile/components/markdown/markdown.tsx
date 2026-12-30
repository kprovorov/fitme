import type { RootContent } from "mdast";
import { memo, useMemo } from "react";
import { View } from "react-native";

import ASTRenderer from "./ast-renderer";
import { createBlockReader } from "./read-blocks";
import type { MarkdownProps } from "./types";

/** Drawn again only once its node is another one, or how it's drawn is. */
const Block = memo(
  ({ node, renderer }: { node: RootContent; renderer: ASTRenderer }) =>
    renderer.render(node)
);

Block.displayName = "MarkdownBlock";

const Markdown = memo(
  ({
    markdown,
    isStreaming = false,
    debug,
    renderRules,
    listBulletStyle,
    styles,
    mergeStyle,
    customBulletElement,
    onLinkPress,
  }: MarkdownProps) => {
    const readBlocks = useMemo(() => createBlockReader(), []);

    const blocks = useMemo(
      () => readBlocks(markdown, isStreaming),
      [isStreaming, markdown, readBlocks]
    );

    const renderer = useMemo(
      () =>
        new ASTRenderer({
          customBulletElement,
          debug,
          listBulletStyle,
          mergeStyle,
          onLinkPress,
          renderRules,
          styles,
        }),
      [
        customBulletElement,
        debug,
        listBulletStyle,
        mergeStyle,
        onLinkPress,
        renderRules,
        styles,
      ]
    );

    return (
      <View>
        {blocks.map(({ key, node }) => (
          <Block key={key} node={node} renderer={renderer} />
        ))}
      </View>
    );
  }
);

Markdown.displayName = "Markdown";

export default Markdown;
