import { GamePiece, Position, GameAction, GameMode, GameState } from '../types/game';
import { Player } from '../data/pieceTypes';
import { getAllLegalMoves, simulateMove, isCheckmate, isInCheck } from './chessLogic';

export type AIDifficulty = 'easy' | 'medium' | 'hard' | 'expert';

const TIME_BUDGETS: Record<AIDifficulty, number> = {
  easy: 250,
  medium: 500,
  hard: 850,
  expert: 1400,
};

const DEPTH_CONFIG: Record<AIDifficulty, number> = {
  easy: 1,
  medium: 2,
  hard: 3,
  expert: 3,
};

const PIECE_VALUES: Record<string, number> = {
  pawn: 100,
  knight: 320,
  bishop: 330,
  rook: 500,
  queen: 900,
  king: 20000,
};

export function getBestAction(
  board: (GamePiece | null)[][],
  player: Player,
  difficulty: AIDifficulty,
  mode: GameMode | 'STANDARD' | 'ANNIHILATION' = 'FIDE_COSMIC',
  _state?: GameState
): GameAction {
  const startTime = performance.now();
  const timeBudget = TIME_BUDGETS[difficulty] ?? 500;
  const maxDepth = DEPTH_CONFIG[difficulty] ?? 2;

  const legalMoves = getAllLegalMoves(board, player);

  if (legalMoves.length === 0) {
    if (mode === 'ANNIHILATION' || mode === 'COSMIC_ANNIHILATION') {
      return { type: 'PASS' };
    }
    if (isCheckmate(board, player)) {
      return { type: 'TERMINAL', result: 'WIN_ANNIHILATION' };
    }
    return { type: 'TERMINAL', result: 'DRAW_STALEMATE' };
  }

  // Always start with a guaranteed legal fallback move
  let bestMove = legalMoves[0];
  let bestScore = -Infinity;

  // Easy mode adds light randomness so beginners can win
  if (difficulty === 'easy' && Math.random() < 0.35) {
    const pick = legalMoves[Math.floor(Math.random() * legalMoves.length)];
    return {
      type: 'MOVE',
      from: pick.piece.position,
      to: pick.move,
    };
  }

  for (let depth = 1; depth <= maxDepth; depth++) {
    if (performance.now() - startTime > timeBudget * 0.85) break;

    let depthBestMove = bestMove;
    let depthBestScore = -Infinity;
    let timedOut = false;

    for (const candidate of legalMoves) {
      if (performance.now() - startTime > timeBudget) {
        timedOut = true;
        break;
      }

      const newBoard = simulateMove(board, candidate.piece.position, candidate.move);
      const score =
        minimax(
          newBoard,
          depth - 1,
          -Infinity,
          Infinity,
          false,
          player,
          startTime,
          timeBudget
        ) +
        Math.random() * 4; // subtle tie-breaker for natural variety

      if (score > depthBestScore) {
        depthBestScore = score;
        depthBestMove = candidate;
      }
    }

    if (!timedOut || depth === 1) {
      bestMove = depthBestMove;
      bestScore = depthBestScore;
    }
  }

  return {
    type: 'MOVE',
    from: bestMove.piece.position,
    to: bestMove.move,
  };
}

function minimax(
  board: (GamePiece | null)[][],
  depth: number,
  alpha: number,
  beta: number,
  isMax: boolean,
  aiPlayer: Player,
  startTime: number,
  timeBudget: number
): number {
  if (depth <= 0 || performance.now() - startTime > timeBudget) {
    return evaluateBoard(board, aiPlayer);
  }

  const player: Player = isMax ? aiPlayer : aiPlayer === 'white' ? 'black' : 'white';
  const moves = getAllLegalMoves(board, player);

  if (moves.length === 0) {
    if (isCheckmate(board, player)) return isMax ? -100000 - depth : 100000 + depth;
    return 0;
  }

  if (isMax) {
    let max = -Infinity;
    for (const m of moves) {
      if (performance.now() - startTime > timeBudget) break;
      const nb = simulateMove(board, m.piece.position, m.move);
      const score = minimax(nb, depth - 1, alpha, beta, false, aiPlayer, startTime, timeBudget);
      if (score > max) max = score;
      if (max > alpha) alpha = max;
      if (beta <= alpha) break;
    }
    return max === -Infinity ? evaluateBoard(board, aiPlayer) : max;
  } else {
    let min = Infinity;
    for (const m of moves) {
      if (performance.now() - startTime > timeBudget) break;
      const nb = simulateMove(board, m.piece.position, m.move);
      const score = minimax(nb, depth - 1, alpha, beta, true, aiPlayer, startTime, timeBudget);
      if (score < min) min = score;
      if (min < beta) beta = min;
      if (beta <= alpha) break;
    }
    return min === Infinity ? evaluateBoard(board, aiPlayer) : min;
  }
}

function evaluateBoard(board: (GamePiece | null)[][], player: Player): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p) {
        const val = PIECE_VALUES[p.type] || 0;
        const centerBonus = (3.5 - Math.abs(r - 3.5) + (3.5 - Math.abs(c - 3.5))) * 3;
        score += p.player === player ? val + centerBonus : -(val + centerBonus);
      }
    }
  }
  if (isInCheck(board, player)) score -= 60;
  const opp: Player = player === 'white' ? 'black' : 'white';
  if (isInCheck(board, opp)) score += 60;
  return score;
}
