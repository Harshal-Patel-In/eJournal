"use client";

import HeadingBlock from "./blocks/heading-block";
import ParagraphBlock from "./blocks/paragraph-block";
import TableBlock from "./blocks/table-block";
import ImageBlock from "./blocks/image-block";
import CodeBlock from "./blocks/code-block";
import ObservationBlock from "./blocks/observation-block";
import ResultBlock from "./blocks/result-block";
import ReferenceBlock from "./blocks/reference-block";
import EquationBlock from "./blocks/equation-block";
import GraphBlock from "./blocks/graph-block";
import ReactionBlock from "./blocks/reaction-block";

interface BlockRendererProps {
  id: string;
  type: string;
  content: any;
  previewMode: boolean;
  allBlocks?: any[];
  forceLightTheme?: boolean;
}

export default function BlockRenderer({ id, type, content, previewMode, allBlocks, forceLightTheme }: BlockRendererProps) {
  switch (type) {
    case "heading":
      return <HeadingBlock id={id} content={content} previewMode={previewMode} />;
    case "paragraph":
      return <ParagraphBlock id={id} content={content} previewMode={previewMode} />;
    case "table":
      return <TableBlock id={id} content={content} previewMode={previewMode} />;
    case "graph":
      return <GraphBlock id={id} content={content} previewMode={previewMode} allBlocks={allBlocks} />;
    case "image":
      return <ImageBlock id={id} content={content} previewMode={previewMode} />;
    case "code":
      return <CodeBlock id={id} content={content} previewMode={previewMode} forceLightTheme={forceLightTheme} />;
    case "observation":
      return <ObservationBlock id={id} content={content} previewMode={previewMode} />;
    case "result":
      return <ResultBlock id={id} content={content} previewMode={previewMode} />;
    case "reference":
      return <ReferenceBlock id={id} content={content} previewMode={previewMode} />;
    case "equation":
      return <EquationBlock id={id} content={content} previewMode={previewMode} />;
    case "reaction":
      return <ReactionBlock id={id} content={content} previewMode={previewMode} forceLightTheme={forceLightTheme} />;
    case "divider":
      return <hr className="border-t-2 border-border/60 my-6 w-full" />;
    case "page_break":
      if (previewMode) {
        return (
          <div className="page-break-after relative flex items-center justify-center my-8 select-none print:block print:h-px print:my-0 print:p-0 print:border-0 print:bg-transparent">
            <div className="absolute inset-0 flex items-center print:hidden" aria-hidden="true">
              <div className="w-full border-t border-dashed border-primary/20"></div>
            </div>
            <span className="relative px-3 bg-background text-[10px] font-bold tracking-wider text-primary/45 uppercase border border-primary/15 rounded-full py-0.5 print:hidden">
              Page Break
            </span>
          </div>
        );
      }
      return (
        <div className="page-break-after relative flex items-center justify-center my-6 select-none print:block print:h-px print:my-0 print:p-0 print:border-0 print:bg-transparent">
          <div className="absolute inset-0 flex items-center print:hidden" aria-hidden="true">
            <div className="w-full border-t border-dashed border-primary/30"></div>
          </div>
          <span className="relative px-3 bg-muted text-[10px] font-bold tracking-wider text-primary/50 uppercase border border-primary/20 rounded-full py-0.5 shadow-xs print:hidden">
            PDF Page Break
          </span>
        </div>
      );
    default:
      return (
        <div className="p-3 bg-destructive/10 text-destructive text-xs rounded-lg border border-destructive/20">
          Unknown block type: <span className="font-bold">{type}</span>
        </div>
      );
  }
}
