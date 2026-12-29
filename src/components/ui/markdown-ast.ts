export type HProperties = Record<string, unknown>;

export interface NodeData {
  hName?: string;
  hProperties?: HProperties;
}

export type AlignType = "left" | "center" | "right" | null;

export interface Text {
  type: "text";
  value: string;
  data?: NodeData;
}

export interface Emphasis {
  type: "emphasis";
  children: PhrasingContent[];
  data?: NodeData;
}

export interface Strong {
  type: "strong";
  children: PhrasingContent[];
  data?: NodeData;
}

export interface Delete {
  type: "delete";
  children: PhrasingContent[];
  data?: NodeData;
}

export interface InlineCode {
  type: "inlineCode";
  value: string;
  data?: NodeData;
}

export interface Break {
  type: "break";
  data?: NodeData;
}

export interface Link {
  type: "link";
  url: string;
  title?: string;
  children: PhrasingContent[];
  data?: NodeData;
}

export interface Image {
  type: "image";
  url: string;
  alt?: string;
  title?: string;
  data?: NodeData;
}

export interface FootnoteReference {
  type: "footnoteReference";
  identifier: string;
  label: string;
  data?: NodeData;
}

export interface FootnoteDefinition {
  identifier: string;
  label: string;
  children: BlockContent[];
}

export interface Html {
  type: "html";
  value: string;
  data?: NodeData;
}

export type PhrasingLeaf = Text | InlineCode | Break | Html;
export type PhrasingFormat = Emphasis | Strong | Delete;
export type PhrasingMedia = Link | Image | FootnoteReference;
export type PhrasingContent = PhrasingLeaf | PhrasingFormat | PhrasingMedia;

export interface Heading {
  type: "heading";
  depth: number;
  children: PhrasingContent[];
  data?: NodeData;
}

export interface Paragraph {
  type: "paragraph";
  children: PhrasingContent[];
  data?: NodeData;
}

export interface Blockquote {
  type: "blockquote";
  children: BlockContent[];
  data?: NodeData;
}

export interface ListItem {
  type: "listItem";
  spread?: boolean;
  checked?: boolean;
  children: BlockContent[];
  data?: NodeData;
}

export interface List {
  type: "list";
  ordered: boolean;
  start?: number;
  spread?: boolean;
  children: ListItem[];
  data?: NodeData;
}

export interface Code {
  type: "code";
  lang?: string;
  meta?: string;
  value: string;
  data?: NodeData;
}

export interface ThematicBreak {
  type: "thematicBreak";
  data?: NodeData;
}

export interface TableCell {
  type: "tableCell";
  children: PhrasingContent[];
  data?: NodeData;
}

export interface TableRow {
  type: "tableRow";
  children: TableCell[];
  data?: NodeData;
}

export interface Table {
  type: "table";
  align?: AlignType[];
  children: TableRow[];
  data?: NodeData;
}

export type LeafBlock = Heading | Paragraph | Code | ThematicBreak;
export type ContainerBlock = Blockquote | List | Table | Html;
export type BlockContent = LeafBlock | ContainerBlock;
export type RootContent = BlockContent;

export interface Root {
  type: "root";
  children: RootContent[];
  footnotes?: FootnoteDefinition[];
  data?: NodeData;
}

export type BlockParent = Root | Blockquote | List | ListItem;
export type TextParent = Heading | Paragraph | Table | TableRow;
export type InlineParent = TableCell | PhrasingFormat | Link;
export type Parents = BlockParent | TextParent | InlineParent;

export type StructuralNode = Root | ListItem | TableRow | TableCell;
export type Nodes = StructuralNode | BlockContent | PhrasingContent;

export interface LinkDefinition {
  url: string;
  title?: string;
}
