import { useState, useCallback, useEffect, useRef } from 'react';
import { GameState, Position } from '../types/game';
import { createInitialGameState, handlePassAction, movePiece } from '../utils/gameState';
import { getValidMoves, isSamePosition, isMoveLegal } from '../utils/chessLogic';
import { toast } from 'sonner';

type SelectionState = 'IDLE' | 'PIECE_SELECTED' | 'SUBMITTING_ACTION' | 'MODAL';

export const useGameState = () => {
  const [gameState, setGameState] = useState<GameState>(createInitialGameState());
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [selectionState, setSelectionState] = useState<SelectionState>('IDLE');
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSelection = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    setGameState((prev) => ({
      ...prev,
      selectedPiece: null,
      validMoves: [],
    }));
    setSelectionState('IDLE');
  }, []);

  const startWatchdog = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = setTimeout(() => {
      setSelectionState((curr) => {
        if (curr !== 'IDLE') {
          setGameState((prev) => ({ ...prev, selectedPiece: null, validMoves: [] }));
        }
        return 'IDLE';
      });
    }, 8000);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectionState !== 'MODAL') {
        clearSelection();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectionState, clearSelection]);

  const selectPiece = useCallback(
    (position: Position) => {
      const piece = gameState.board[position.row][position.col];

      if (gameState.selectedPiece && isSamePosition(gameState.selectedPiece.position, position)) {
        clearSelection();
        return;
      }

      if (!piece || piece.player !== gameState.currentPlayer) {
        if (piece && piece.player !== gameState.currentPlayer) {
          toast.error('Not your piece!');
        } else {
          clearSelection();
        }
        return;
      }

      if (piece.isStunned) {
        toast.error('Piece is stunned!');
        clearSelection();
        return;
      }

      const allMoves = getValidMoves(piece, gameState.board, gameState.enPassantTarget, true);
      const validMoves = allMoves.filter((move) =>
        isMoveLegal(gameState.board, piece, move, gameState.currentPlayer)
      );

      if (validMoves.length === 0) {
        toast.error('No legal moves for this piece!');
        clearSelection();
        return;
      }

      setSelectionVersion((v) => v + 1);
      setGameState((prev) => ({
        ...prev,
        selectedPiece: piece,
        validMoves,
      }));
      setSelectionState('PIECE_SELECTED');
      startWatchdog();
    },
    [gameState, clearSelection, startWatchdog]
  );

  const makeMove = useCallback(
    async (to: Position) => {
      if (!gameState.selectedPiece) return;

      // Allow switching directly to another friendly piece without extra tap
      const targetPiece = gameState.board[to.row][to.col];
      if (targetPiece && targetPiece.player === gameState.currentPlayer) {
        selectPiece(to);
        return;
      }

      const isValid = gameState.validMoves.some((move) => isSamePosition(move, to));
      if (!isValid) {
        clearSelection();
        return;
      }

      try {
        setSelectionState('SUBMITTING_ACTION');
        const from = gameState.selectedPiece.position;
        setGameState((prev) => movePiece(prev, from, to));
        setSelectionVersion((v) => v + 1);
      } catch (error) {
        toast.error('Move failed!');
        console.error(error);
      } finally {
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        setSelectionState('IDLE');
      }
    },
    [gameState, selectPiece, clearSelection]
  );

  /**
   * Atomic server/AI move execution — avoids stale-closure selectPiece/makeMove race conditions.
   */
  const applyDirectMove = useCallback((from: Position, to: Position) => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    setGameState((prev) => movePiece(prev, from, to));
    setSelectionVersion((v) => v + 1);
    setSelectionState('IDLE');
  }, []);

  const applyPass = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    setGameState((prev) => handlePassAction(prev));
    setSelectionVersion((v) => v + 1);
    setSelectionState('IDLE');
  }, []);

  const resetGame = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    setGameState(createInitialGameState());
    setSelectionVersion(0);
    setSelectionState('IDLE');
  }, []);

  return {
    gameState,
    selectPiece,
    makeMove,
    applyDirectMove,
    applyPass,
    resetGame,
    selectionVersion,
    selectionState,
    clearSelection,
  };
};
