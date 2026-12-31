import { Box } from "@mantine/core";
import { type Color, makeSquare, makeUci, parseSquare, parseUci } from "chessops";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { useAtomValue } from "jotai";
import { Chessground } from "@/chessground/Chessground";
import { moveHighlightAtom, showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
import classes from "@/styles/Chessboard.module.css";
import { positionFromFen } from "@/utils/chessops";
import PromotionModal from "../boards/PromotionModal";
import { usePendingPromotion } from "../boards/usePendingPromotion";
import { needsPromotion, normalizeMove } from "./lessons";

function CoachBoard({
  fen,
  orientation,
  lastMove,
  arrows = [],
  circle,
  onMove,
}: {
  fen: string;
  orientation: Color;
  lastMove?: string;
  arrows?: { move: string; brush: "red" | "green" }[];
  /** A square to point out. */
  circle?: string;
  /** Leave out to lock the board. */
  onMove?: (uci: string) => void;
}) {
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const showDests = useAtomValue(showDestsAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const [pendingMove, setPendingMove] = usePendingPromotion(fen);

  const [pos] = positionFromFen(fen);
  const turn = pos?.turn ?? "white";
  const squares = (uci: string) => chessgroundMove(parseUci(uci)!);

  return (
    <Box
      className={classes.chessboard}
      style={{ flex: "none", width: "min(100vh - 5rem, 100vw - 30rem)" }}
    >
      <PromotionModal
        pendingMove={pendingMove}
        cancelMove={() => setPendingMove(null)}
        confirmMove={(role) => {
          if (!pendingMove) return;
          setPendingMove(null);
          onMove?.(normalizeMove(fen, makeUci({ ...pendingMove, promotion: role })));
        }}
        turn={turn}
        orientation={orientation}
      />
      <Chessground
        animation={{ enabled: true }}
        coordinates
        coordinatesOnSquares={showCoordinates === "all"}
        orientation={orientation}
        drawable={{
          enabled: true,
          visible: true,
          autoShapes: [
            ...arrows.map(({ move, brush }) => {
              const [orig, dest] = squares(move);
              return { orig, dest, brush };
            }),
            ...(circle ? [{ orig: makeSquare(parseSquare(circle)!), brush: "green" }] : []),
          ],
        }}
        movable={{
          free: false,
          color: onMove ? turn : undefined,
          dests: pos && onMove ? chessgroundDests(pos) : undefined,
          showDests,
          events: {
            after: (orig, dest) => {
              if (needsPromotion(fen, orig + dest)) {
                setPendingMove({ from: parseSquare(orig)!, to: parseSquare(dest)! });
              } else {
                onMove?.(normalizeMove(fen, orig + dest));
              }
            },
          },
        }}
        lastMove={moveHighlight && lastMove ? squares(lastMove) : undefined}
        turnColor={turn}
        fen={fen}
        check={moveHighlight && pos?.isCheck()}
      />
    </Box>
  );
}

export default CoachBoard;
