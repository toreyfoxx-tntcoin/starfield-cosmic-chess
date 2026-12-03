import React, { useState, useEffect, useRef } from 'react';
import { ChessBoard } from './ChessBoard';
import { GameHUD } from './GameHUD';
import CheckmateModal from './CheckmateModal';
import { useGameState } from '../hooks/useGameState';
import { useAnalytics } from '../hooks/useAnalytics';
import { isCheckmate, isInCheck } from '../utils/chessLogic';
import { getBestAction, AIDifficulty } from '../utils/aiOpponentV2';
import { captureError, addBreadcrumb } from '../utils/sentry';
import { toast } from 'sonner';

interface GameScreenProps {
  onBack: () => void;
  vsAI?: boolean;
  aiDifficulty?: AIDifficulty;
}

export const GameScreen: React.FC<GameScreenProps> = ({
  onBack,
  vsAI = false,
  aiDifficulty = 'medium',
}) => {
  const { gameState, selectPiece, makeMove, applyDirectMove, applyPass, resetGame } = useGameState();
  const { trackGameStart, trackGameEnd } = useAnalytics();

  const [showCheckmateModal, setShowCheckmateModal] = useState(false);
  const [winner, setWinner] = useState<'white' | 'black' | null>(null);
  const [gameMode, setGameMode] = useState<'STANDARD' | 'ANNIHILATION'>('STANDARD');
  const [ratedLocked, setRatedLocked] = useState(false);
  const [isAIThinking, setIsAIThinking] = useState(false);
  const [startTime] = useState(Date.now());
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    trackGameStart(vsAI ? 'ai' : 'multiplayer', vsAI ? aiDifficulty : undefined);
    addBreadcrumb('Game started', 'game', { vsAI, aiDifficulty, gameMode });
  }, []);

  // Check for checkmate or annihilation win
  useEffect(() => {
    if (gameMode === 'STANDARD') {
      const currentPlayer = gameState.currentPlayer;
      if (isCheckmate(gameState.board, currentPlayer)) {
        const winningPlayer = currentPlayer === 'white' ? 'black' : 'white';
        setWinner(winningPlayer);
        setShowCheckmateModal(true);
      }
    } else if (gameMode === 'ANNIHILATION') {
      const whitePieces = gameState.board.flat().filter((p) => p && p.player === 'white');
      const blackPieces = gameState.board.flat().filter((p) => p && p.player === 'black');

      if (whitePieces.length === 0) {
        toast.info('Black wins by Annihilation!');
        resetGame();
        onBack();
      } else if (blackPieces.length === 0) {
        toast.info('White wins by Annihilation!');
        resetGame();
        onBack();
      }
    }
  }, [gameState.board, gameState.currentPlayer, gameMode, resetGame, onBack]);

  // Clean, cancellation-safe AI turn execution (zero stale closures)
  useEffect(() => {
    if (aiTimerRef.current) {
      clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }

    if (!vsAI || gameState.phase !== 'PLAYING' || gameState.currentPlayer !== 'black' || showCheckmateModal) {
      setIsAIThinking(false);
      return;
    }

    setIsAIThinking(true);
    let cancelled = false;

    aiTimerRef.current = setTimeout(() => {
      if (cancelled) return;
      try {
        const bestAction = getBestAction(
          gameState.board,
          'black',
          aiDifficulty,
          gameMode,
          gameState
        );

        if (cancelled) return;

        if (bestAction.type === 'PASS') {
          toast.info('AI passes — no legal moves');
          applyPass();
          setIsAIThinking(false);
          return;
        }

        if (bestAction.type === 'TERMINAL') {
          if (bestAction.result === 'DRAW_STALEMATE') {
            toast.info('Stalemate — Draw!');
          } else {
            toast.success('Checkmate! You win!');
            setWinner('white');
            setShowCheckmateModal(true);
          }
          setIsAIThinking(false);
          return;
        }

        if (bestAction.type === 'MOVE' && bestAction.from && bestAction.to) {
          applyDirectMove(bestAction.from, bestAction.to);
          setIsAIThinking(false);
        } else {
          toast.info('No legal moves remaining.');
          setIsAIThinking(false);
        }
      } catch (error) {
        captureError(error as Error);
        setIsAIThinking(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      if (aiTimerRef.current) {
        clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
    };
  }, [
    gameState.turnCount,
    gameState.currentPlayer,
    gameState.phase,
    vsAI,
    aiDifficulty,
    showCheckmateModal,
    gameMode,
    applyDirectMove,
    applyPass,
  ]);

  const handleSquareClick = (position: { row: number; col: number }) => {
    if (vsAI && (gameState.currentPlayer === 'black' || isAIThinking)) return;
    if (gameState.selectedPiece) {
      makeMove(position);
    } else {
      selectPiece(position);
    }
  };

  const handleEndGame = () => {
    const duration = Math.floor((Date.now() - startTime) / 1000);
    trackGameEnd('checkmate', duration, vsAI ? 'ai' : 'multiplayer');
    setShowCheckmateModal(false);
    toast.success(`${winner === 'white' ? 'White' : 'Black'} wins by Checkmate!`);
    resetGame();
    onBack();
  };

  const handleContinue = () => {
    setGameMode('ANNIHILATION');
    setRatedLocked(true);
    setShowCheckmateModal(false);
    toast.info('Continuing in Annihilation Mode');
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-950 via-slate-950 to-black text-white p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex justify-between items-center mb-4">
          <button
            onClick={onBack}
            className="px-4 py-2 bg-slate-900/80 hover:bg-slate-800/80 backdrop-blur-sm rounded-lg transition-colors border border-cyan-500/30"
          >
            ← Back to Menu
          </button>
          <div className="flex gap-2">
            {gameMode === 'ANNIHILATION' && (
              <div className="px-4 py-2 bg-purple-600/80 backdrop-blur-sm rounded-lg border border-purple-400/50 text-sm">
                Annihilation Mode
              </div>
            )}
            {ratedLocked && (
              <div className="px-4 py-2 bg-yellow-600/80 backdrop-blur-sm rounded-lg border border-yellow-400/50 text-sm">
                Rated result locked
              </div>
            )}
            {isInCheck(gameState.board, gameState.currentPlayer) && gameMode === 'STANDARD' && (
              <div className="px-4 py-2 bg-red-600/80 backdrop-blur-sm rounded-lg border border-red-400/50 animate-pulse text-sm">
                Check!
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2">
            <ChessBoard gameState={gameState} onSquareClick={handleSquareClick} />
          </div>

          <div>
            <GameHUD gameState={gameState} onReset={resetGame} isAIThinking={isAIThinking} />
          </div>
        </div>
      </div>

      {winner && (
        <CheckmateModal
          isOpen={showCheckmateModal}
          winner={winner}
          isRated={false}
          onEndGame={handleEndGame}
          onContinue={handleContinue}
        />
      )}
    </div>
  );
};
