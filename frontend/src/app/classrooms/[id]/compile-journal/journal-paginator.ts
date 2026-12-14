export interface PaginatedBlock {
  id: string;
  type: string;
  content?: Record<string, unknown>;
}

export interface PaginablePractical<
  TBlock extends PaginatedBlock = PaginatedBlock,
  TAssignment = unknown,
  TJournal = unknown,
> {
  index: number;
  assignment: TAssignment;
  journal: TJournal | null;
  blocks: TBlock[];
}

export interface PracticalPageSlice<TBlock extends PaginatedBlock = PaginatedBlock> {
  sliceIndex: number;
  isFirstSlice: boolean;
  isLastSlice: boolean;
  showEmptyPlaceholder: boolean;
  blocks: TBlock[];
  includeSignature: boolean;
}

// ISO A4 body height budget in 96dpi CSS px:
// 297mm (1122.5px) - 24mm top/bottom padding (90.7px) - footer (~34px) - safety buffer (~57px) = 940px
export const A4_MAX_BODY_HEIGHT_PX = 940;
const BLOCK_VERTICAL_GAP_PX = 20;
const CONTINUATION_HEADER_PX = 44;

/**
 * Splits a practical's header, ordered content blocks, manual page breaks,
 * and final instructor signature block into exact A4-sized page slices using
 * measured DOM heights.
 */
export function paginatePractical<
  TBlock extends PaginatedBlock,
  TAssignment,
  TJournal,
>(
  item: PaginablePractical<TBlock, TAssignment, TJournal>,
  measuredHeights: Record<string, number>
): PracticalPageSlice<TBlock>[] {
  const keyPrefix = `p-${item.index}`;
  const headerH = measuredHeights[`${keyPrefix}-header`] ?? 140;
  const sigH = measuredHeights[`${keyPrefix}-sig`] ?? 95;
  const emptyH = measuredHeights[`${keyPrefix}-empty`] ?? 84;
  const blocks = item.blocks || [];

  // Empty practical fits cleanly on a single page with its empty notice + signature bar
  if (blocks.length === 0) {
    return [
      {
        sliceIndex: 0,
        isFirstSlice: true,
        isLastSlice: true,
        showEmptyPlaceholder: true,
        blocks: [],
        includeSignature: true,
      },
    ];
  }

  const slices: Array<{ blocks: TBlock[]; includeSignature: boolean }> = [
    { blocks: [], includeSignature: false },
  ];
  let currentHeight = headerH + BLOCK_VERTICAL_GAP_PX;

  for (const block of blocks) {
    if (block.type === "page_break") {
      // Honor manual PDF/preview page break by starting a fresh page slice
      if (slices[slices.length - 1].blocks.length > 0 || slices.length === 1) {
        slices.push({ blocks: [], includeSignature: false });
        currentHeight = CONTINUATION_HEADER_PX;
      }
      continue;
    }

    const blockH = measuredHeights[`${keyPrefix}-block-${block.id}`] ?? 80;
    const addedH = blockH + BLOCK_VERTICAL_GAP_PX;

    const currentSlice = slices[slices.length - 1];
    const hasExistingContent = currentSlice.blocks.length > 0 || slices.length === 1;

    // Move block to next page if adding it would exceed printable A4 height (unless slice has no blocks yet)
    if (
      hasExistingContent &&
      currentSlice.blocks.length > 0 &&
      currentHeight + addedH > A4_MAX_BODY_HEIGHT_PX
    ) {
      slices.push({ blocks: [block], includeSignature: false });
      currentHeight = CONTINUATION_HEADER_PX + addedH;
    } else {
      currentSlice.blocks.push(block);
      currentHeight += addedH;
    }
  }

  // Drop empty trailing slice only if a trailing page_break appeared at the very end with nothing after it
  if (slices.length > 1 && slices[slices.length - 1].blocks.length === 0) {
    const prior = slices[slices.length - 2];
    if (prior.blocks.length > 0) {
      slices.pop();
      currentHeight =
        (slices.length === 1 ? headerH + BLOCK_VERTICAL_GAP_PX : CONTINUATION_HEADER_PX) +
        prior.blocks.reduce(
          (sum, b) => sum + (measuredHeights[`${keyPrefix}-block-${b.id}`] ?? 80) + BLOCK_VERTICAL_GAP_PX,
          0
        );
    }
  }

  // Check if signature bar fits comfortably at the end of the final content slice
  if (currentHeight + sigH + 16 > A4_MAX_BODY_HEIGHT_PX && slices[slices.length - 1].blocks.length > 0) {
    slices.push({ blocks: [], includeSignature: true });
  } else {
    slices[slices.length - 1].includeSignature = true;
  }

  // Ensure empty first page still displays placeholder if only page_break blocks existed
  const hasVisibleBlocks = slices.some((s) => s.blocks.length > 0);
  const showEmpty = !hasVisibleBlocks && emptyH > 0;

  return slices.map((s, idx) => ({
    sliceIndex: idx,
    isFirstSlice: idx === 0,
    isLastSlice: idx === slices.length - 1,
    showEmptyPlaceholder: showEmpty && idx === 0,
    blocks: s.blocks,
    includeSignature: s.includeSignature,
  }));
}

/**
 * Splits Index Table rows across pages cleanly so large classrooms never clip the table.
 */
export function chunkIndexRows<T>(
  rows: T[],
  firstPageRows = 13,
  subsequentPageRows = 17
): T[][] {
  if (rows.length <= firstPageRows) return [rows];
  const chunks: T[][] = [rows.slice(0, firstPageRows)];
  let cursor = firstPageRows;
  while (cursor < rows.length) {
    chunks.push(rows.slice(cursor, cursor + subsequentPageRows));
    cursor += subsequentPageRows;
  }
  return chunks;
}
