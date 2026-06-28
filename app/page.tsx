"use client";

import React, { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { Camera, Gamepad2, Play, RotateCcw, ShieldAlert, Cpu, Zap, Radio, CheckCircle, Activity, Award, Coins } from "lucide-react";

// Types mapping directly to SML declarations
type GameStatus = "idle" | "loading" | "playing" | "paused" | "game_over" | "error";
type Lane = "left" | "middle" | "right";
type PlayerState = "running" | "jumping" | "sliding" | "hit";
type GestureType = "none" | "left" | "center" | "right" | "jump" | "slide" | "pinch";
type StabilityType = "poor" | "fair" | "good" | "excellent";

interface ObstacleItem {
  id: number;
  lane: Lane;
  type: "barrier" | "low_barrier" | "high_barrier";
  y: number; // 0 (top) to 600 (bottom)
  speed: number;
}

interface CoinItem {
  id: number;
  lane: Lane;
  y: number;
  value: number;
  collected: boolean;
}

export default function GamePage() {
  // References for functional DOM/Canvas pipelines
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // States mirroring SML specifications
  const [gameStatus, setGameStatus] = useState<GameStatus>("idle");
  const [score, setScore] = useState<number>(0);
  const [highScore, setHighScore] = useState<number>(0);
  const [coins, setCoins] = useState<number>(0);
  const [speed, setSpeed] = useState<number>(5);
  
  const [playerLane, setPlayerLane] = useState<Lane>("middle");
  const [playerState, setPlayerState] = useState<PlayerState>("running");
  const [playerYOffset, setPlayerYOffset] = useState<number>(0); // Dynamic vertical tracking for jump/slide

  // Dynamic Telemetry states
  const [handDetected, setHandDetected] = useState<boolean>(false);
  const [gestureDirection, setGestureDirection] = useState<GestureType>("none");
  const [confidence, setConfidence] = useState<number>(0);
  const [delayMs, setDelayMs] = useState<number>(0);
  const [fps, setFps] = useState<number>(0);
  const [stability, setStability] = useState<StabilityType>("fair");
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Volatile internal state parameters avoiding state batching problems within execution frame loops
  const mutableState = useRef({
    status: "idle" as GameStatus,
    score: 0,
    coins: 0,
    speed: 5,
    lane: "middle" as Lane,
    pState: "running" as PlayerState,
    yOffset: 0,
    obstacles: [] as ObstacleItem[],
    coinsList: [] as CoinItem[],
    nextObstacleId: 0,
    nextCoinId: 0,
    lastSpawnTime: 0,
    lastFrameTime: performance.now(),
    fpsCounter: 0,
    fpsTimer: performance.now(),
    jumpTimer: 0,
    slideTimer: 0
  });

  // Sync mutable reference with component states for React updates
  const syncMutableRef = () => {
    mutableState.current.status = gameStatus;
    mutableState.current.score = score;
    mutableState.current.coins = coins;
    mutableState.current.speed = speed;
    mutableState.current.lane = playerLane;
    mutableState.current.pState = playerState;
    mutableState.current.yOffset = playerYOffset;
  };

  useEffect(() => {
    syncMutableRef();
  }, [gameStatus, score, coins, speed, playerLane, playerState, playerYOffset]);

  // Handle initialization lifecycle steps ordered: load_wasm -> load_hand_model -> wait_until_model_ready -> request_camera_permission -> start_video_stream
  const initializeEngine = async () => {
    setGameStatus("loading");
    try {
      // Step 1 & 2: load_wasm & load_hand_model
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm"
      );
      
      const landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "GPU"
        },
        runningMode: "VIDEO",
        numHands: 1
      });
      
      handLandmarkerRef.current = landmarker;

      // Step 4 & 5: request_camera_permission & start_video_stream
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires localhost or HTTPS.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" },
        audio: false
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.addEventListener("loadedmetadata", () => {
          // Step 6 & 7: wait_until_video_metadata_loaded & initialize_game
          setGameStatus("idle");
          triggerGameReset();
        });
      }
    } catch (err: any) {
      setGameStatus("error");
      setErrorMessage(err?.message || "Failed configuring runtime environment constraints.");
    }
  };

  const triggerGameReset = () => {
    mutableState.current.score = 0;
    mutableState.current.coins = 0;
    mutableState.current.speed = 5;
    mutableState.current.lane = "middle";
    mutableState.current.pState = "running";
    mutableState.current.yOffset = 0;
    mutableState.current.obstacles = [];
    mutableState.current.coinsList = [];
    mutableState.current.lastSpawnTime = performance.now();
    
    setScore(0);
    setCoins(0);
    setSpeed(5);
    setPlayerLane("middle");
    setPlayerState("running");
    setPlayerYOffset(0);
    
    setGameStatus("playing");
    mutableState.current.status = "playing";
  };

  // Keyboard controls fallback interaction handler mapping
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const current = mutableState.current;
      if (current.status !== "playing") {
        if (e.code === "Space" && current.status === "game_over") {
          triggerGameReset();
        }
        if (e.code === "KeyP") {
          if (current.status === "paused") {
            setGameStatus("playing");
          }
        }
        return;
      }

      switch (e.key) {
        case "ArrowLeft":
        case "a":
        case "A":
          if (current.lane === "middle") setPlayerLane("left");
          else if (current.lane === "right") setPlayerLane("middle");
          break;
        case "ArrowRight":
        case "d":
        case "D":
          if (current.lane === "middle") setPlayerLane("right");
          else if (current.lane === "left") setPlayerLane("middle");
          break;
        case "ArrowUp":
        case "w":
        case "W":
          if (current.pState === "running") {
            setPlayerState("jumping");
            setPlayerYOffset(-60);
            current.jumpTimer = 25; 
          }
          break;
        case "ArrowDown":
        case "s":
        case "S":
          if (current.pState === "running") {
            setPlayerState("sliding");
            setPlayerYOffset(25);
            current.slideTimer = 25;
          }
          break;
        case "p":
        case "P":
          setGameStatus("paused");
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Main high-performance frame animation loop
  useEffect(() => {
    const gameLoop = (timestamp: number) => {
      const state = mutableState.current;
      
      // Calculate delta metrics
      state.fpsCounter++;
      if (timestamp > state.fpsTimer + 1000) {
        setFps(Math.round((state.fpsCounter * 1000) / (timestamp - state.fpsTimer)));
        state.fpsCounter = 0;
        state.fpsTimer = timestamp;
      }

      // Step 9 & 10: read_hand_input & classify_hand_gesture
      if (videoRef.current && videoRef.current.readyState === 4 && handLandmarkerRef.current) {
        const startTimeMs = performance.now();
        const detections = handLandmarkerRef.current.detectForVideo(videoRef.current, timestamp);
        const processingTime = performance.now() - startTimeMs;
        setDelayMs(processingTime);

        if (detections.landmarks && detections.landmarks.length > 0) {
          setHandDetected(true);
          const hand = detections.landmarks[0];
          
          // Normalized tracking telemetry setup matching criteria
          if (detections.handedness && detections.handedness[0]) {
            const scoreConf = detections.handedness[0][0].score;
            setConfidence(scoreConf);
            setStability(scoreConf > 0.85 ? "excellent" : scoreConf > 0.7 ? "good" : "fair");
          }

          // Gesture mappings
          const indexTip = hand[8];
          const thumbTip = hand[4];

          // Compute pinch condition distance tracking metric rules
          const distance = Math.sqrt(
            Math.pow(indexTip.x - thumbTip.x, 2) + 
            Math.pow(indexTip.y - thumbTip.y, 2) + 
            Math.pow(indexTip.z - thumbTip.z, 2)
          );

          if (distance < 0.04) {
            setGestureDirection("pinch");
            if (state.status === "game_over") {
              triggerGameReset();
            }
          } else {
            // Horizontal lane detection zones (inversion due to mirror feed mapping layout)
            if (indexTip.x > 0.65) {
              setGestureDirection("left");
              setPlayerLane("left");
            } else if (indexTip.x < 0.35) {
              setGestureDirection("right");
              setPlayerLane("right");
            } else {
              setGestureDirection("center");
              setPlayerLane("middle");
            }

            // Vertical action detection states
            if (indexTip.y < 0.3 && state.pState === "running") {
              setGestureDirection("jump");
              setPlayerState("jumping");
              setPlayerYOffset(-60);
              state.jumpTimer = 25;
            } else if (indexTip.y > 0.7 && state.pState === "running") {
              setGestureDirection("slide");
              setPlayerState("sliding");
              setPlayerYOffset(25);
              state.slideTimer = 25;
            }
          }

          // Step 21: Render preview configuration graph skeleton framework
          renderHandPreview(hand);
        } else {
          setHandDetected(false);
          setGestureDirection("none");
          clearHandCanvas();
        }
      }

      // Physics and structural gameplay adjustments loop updates
      if (state.status === "playing") {
        // Dynamic Player state decay loops
        if (state.pState === "jumping") {
          state.jumpTimer--;
          if (state.jumpTimer <= 0) {
            setPlayerState("running");
            setPlayerYOffset(0);
          }
        }
        if (state.pState === "sliding") {
          state.slideTimer--;
          if (state.slideTimer <= 0) {
            setPlayerState("running");
            setPlayerYOffset(0);
          }
        }

        // Spawn sequence timing parameters
        if (timestamp - state.lastSpawnTime > 2000 - state.speed * 100) {
          const lanes: Lane[] = ["left", "middle", "right"];
          const selectedLane = lanes[Math.floor(Math.random() * lanes.length)];
          
          if (Math.random() > 0.4) {
            const types: ("barrier" | "low_barrier" | "high_barrier")[] = ["barrier", "low_barrier", "high_barrier"];
            state.obstacles.push({
              id: state.nextObstacleId++,
              lane: selectedLane,
              type: types[Math.floor(Math.random() * types.length)],
              y: -50,
              speed: state.speed
            });
          } else {
            state.coinsList.push({
              id: state.nextCoinId++,
              lane: selectedLane,
              y: -50,
              value: 1,
              collected: false
            });
          }
          state.lastSpawnTime = timestamp;
        }

        // Object movement updates & Step 16/17 Constraints enforcement calculations
        state.obstacles.forEach((obs) => (obs.y += obs.speed));
        state.coinsList.forEach((coin) => (coin.y += state.speed));

        // Check horizontal overlap metrics positions
        const laneXValues: Record<Lane, number> = { left: 80, middle: 200, right: 320 };
        const currentPx = laneXValues[state.lane];
        const currentPy = 480; 

        // Collision logic calculation
        state.obstacles.forEach((obs) => {
          const obsX = laneXValues[obs.lane];
          if (obs.y > currentPy - 40 && obs.y < currentPy + 40 && obs.lane === state.lane) {
            // Verify structural dodge compatibility (Jump bypasses low_barrier, Slide bypasses high_barrier)
            if (obs.type === "low_barrier" && state.pState === "jumping") return;
            if (obs.type === "high_barrier" && state.pState === "sliding") return;

            setGameStatus("game_over");
            state.status = "game_over";
          }
        });

        // Coin tracking accumulation rules
        state.coinsList.forEach((coin) => {
          if (!coin.collected && coin.y > currentPy - 30 && coin.y < currentPy + 30 && coin.lane === state.lane) {
            coin.collected = true;
            const absoluteCoins = state.coins + 1;
            state.coins = absoluteCoins;
            setCoins(absoluteCoins);
            state.score += 50; 
          }
        });

        // Clean arrays of entities out of boundary context targets
        state.obstacles = state.obstacles.filter((obs) => obs.y < 650);
        state.coinsList = state.coinsList.filter((coin) => coin.y < 650 && !coin.collected);

        // Frame increments updates
        state.score += 1;
        setScore(state.score);
        
        if (state.score > highScore) {
          setHighScore(state.score);
        }

        // Incremental difficulty tuning parameters configurations
        if (state.score % 500 === 0) {
          state.speed += 0.5;
          setSpeed(state.speed);
        }
      }

      // Step 20: render_frame primary logic canvas execution
      renderGameView();

      animationFrameRef.current = requestAnimationFrame(gameLoop);
    };

    if (gameStatus === "playing") {
      animationFrameRef.current = requestAnimationFrame(gameLoop);
    } else {
      // Still process drawing loop frames when structural menus run
      animationFrameRef.current = requestAnimationFrame(gameLoop);
    }

    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, [gameStatus, highScore]);

  // Canvas drawing layout rendering implementations
  const renderGameView = () => {
    const canvas = gameCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const state = mutableState.current;

    // Redraw Canvas environment frame bounds
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Render road canvas grid infrastructure
    ctx.fillStyle = "#1f2937";
    ctx.fillRect(40, 0, 320, canvas.height);

    // Draw lane division separation boundaries lines variables
    ctx.strokeStyle = "#4b5563";
    ctx.setLineDash([20, 20]);
    ctx.lineWidth = 4;
    
    ctx.beginPath();
    ctx.moveTo(160, 0); ctx.lineTo(160, canvas.height);
    ctx.moveTo(280, 0); ctx.lineTo(280, canvas.height);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw Coins
    state.coinsList.forEach((coin) => {
      const laneXValues: Record<Lane, number> = { left: 100, middle: 220, right: 340 };
      ctx.fillStyle = "#fbbf24";
      ctx.beginPath();
      ctx.arc(laneXValues[coin.lane], coin.y, 14, 0, Math.PI * 2);
      ctx.fill();
      // Coin inner details
      ctx.strokeStyle = "#d97706";
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // Draw Obstacles
    state.obstacles.forEach((obs) => {
      const laneXValues: Record<Lane, number> = { left: 60, middle: 180, right: 300 };
      
      if (obs.type === "barrier") ctx.fillStyle = "#ef4444";
      else if (obs.type === "low_barrier") ctx.fillStyle = "#f97316";
      else ctx.fillStyle = "#ec4899";

      ctx.fillRect(laneXValues[obs.lane], obs.y, 80, 30);
      
      // Top bar style details border markers
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(laneXValues[obs.lane], obs.y, 80, 5);
    });

    // Draw Player asset context models
    const laneXValues: Record<Lane, number> = { left: 76, middle: 196, right: 316 };
    const px = laneXValues[state.lane];
    const py = 480 + state.yOffset;

    ctx.fillStyle = "#7C3AED";
    // Scale body dependent on dynamic runtime parameters structure configurations
    let pw = 48;
    let ph = 72;
    if (state.pState === "sliding") {
      pw = 54;
      ph = 40;
    }

    // Shadow effect styling parameters
    ctx.fillStyle = "rgba(124, 58, 237, 0.4)";
    ctx.fillRect(px - 4, py - 4, pw + 8, ph + 8);

    ctx.fillStyle = "#7C3AED";
    ctx.fillRect(px, py, pw, ph);

    // Player head details
    ctx.fillStyle = "#a78bfa";
    if (state.pState !== "sliding") {
      ctx.fillRect(px + 12, py + 10, 24, 20);
    } else {
      ctx.fillRect(px + 30, py + 10, 16, 16);
    }
  };

  const renderHandPreview = (landmarks: any[]) => {
    const canvas = handCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Step 21: Draw tracking structure elements
    ctx.fillStyle = "#7C3AED";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
    ctx.lineWidth = 2;

    // Matrix array rules definition mapping graph nodes configurations
    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4],
      [0, 5], [5, 6], [6, 7], [7, 8],
      [0, 9], [9, 10], [10, 11], [11, 12],
      [0, 13], [13, 14], [14, 15], [15, 16],
      [0, 17], [17, 18], [18, 19], [19, 20],
      [5, 9], [9, 13], [13, 17]
    ];

    // Render skeleton connectors layout components
    connections.forEach(([start, end]) => {
      const pt1 = landmarks[start];
      const pt2 = landmarks[end];
      ctx.beginPath();
      ctx.moveTo(pt1.x * canvas.width, pt1.y * canvas.height);
      ctx.lineTo(pt2.x * canvas.width, pt2.y * canvas.height);
      ctx.stroke();
    });

    // Render index tracker target indicators nodes
    landmarks.forEach((landmark, index) => {
      ctx.fillStyle = index === 8 ? "#ef4444" : index === 4 ? "#3b82f6" : "#7C3AED";
      ctx.beginPath();
      ctx.arc(landmark.x * canvas.width, landmark.y * canvas.height, index === 8 || index === 4 ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
    });
  };

  const clearHandCanvas = () => {
    const canvas = handCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  return (
    <div className="min-h-screen p-4 md:p-8 flex flex-col items-center justify-center">
      {/* View Header Panel */}
      <div className="w-full max-w-6xl mb-6 flex flex-col sm:flex-row justify-between items-center gap-4 glass-panel p-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-purple-400 to-indigo-500 bg-clip-text text-transparent">
            HANDTRACK RUNNER
          </h1>
          <p className="text-sm text-gray-400 mt-1">Jorj project #4</p>
        </div>
        
        {/* Scoreboard metrics layout panel view models */}
        <div className="flex gap-4 sm:gap-8">
          <div className="flex items-center gap-3 bg-gray-900/60 px-4 py-2 rounded-lg border border-gray-800">
            <Award className="text-purple-400 w-5 h-5" />
            <div>
              <p className="text-xs uppercase text-gray-500 font-bold">Score</p>
              <p className="text-xl font-mono font-bold text-white">{score}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 bg-gray-900/60 px-4 py-2 rounded-lg border border-gray-800">
            <Coins className="text-yellow-400 w-5 h-5" />
            <div>
              <p className="text-xs uppercase text-gray-500 font-bold">Coins</p>
              <p className="text-xl font-mono font-bold text-white">{coins}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 bg-gray-900/60 px-4 py-2 rounded-lg border border-gray-800">
            <Activity className="text-emerald-400 w-5 h-5" />
            <div>
              <p className="text-xs uppercase text-gray-500 font-bold">High Score</p>
              <p className="text-xl font-mono font-bold text-white">{highScore}</p>
            </div>
          </div>
        </div>
      </div>

      {/* SML declared GameDashboardLayout: Left = Main Canvas, Right = Camera/Telemetry Panel */}
      <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Main gameplay view frame engine */}
        <div className="lg:col-span-7 flex flex-col items-center glass-panel p-4 relative overflow-hidden aspect-[4/5] sm:aspect-auto">
          <div className="relative border border-gray-800 rounded-lg overflow-hidden bg-gray-950">
            <canvas 
              ref={gameCanvasRef} 
              width={400} 
              height={550}
              className="w-full max-w-full block shadow-inner"
            />

            {/* Application states overlays view models */}
            {gameStatus === "idle" && (
              <div className="absolute inset-0 bg-gray-950/90 flex flex-col items-center justify-center p-6 text-center">
                <div className="w-16 h-16 rounded-full bg-purple-600/20 flex items-center justify-center text-purple-400 border border-purple-500/30 mb-4 animate-pulse">
                  <Gamepad2 className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold mb-2">Initialize Core Runtime Engines</h3>
                <p className="text-sm text-gray-400 max-w-sm mb-6">
                  Mounts local browser canvas processing modules alongside remote asset pipelines context layers.
                </p>
                <button
                  onClick={initializeEngine}
                  className="px-6 py-3 bg-purple-600 hover:bg-purple-700 active:scale-95 text-white font-medium rounded-lg shadow-md transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" /> Launch System
                </button>
              </div>
            )}

            {gameStatus === "loading" && (
              <div className="absolute inset-0 bg-gray-950/90 flex flex-col items-center justify-center p-6 text-center">
                <div className="w-12 h-12 border-4 border-purple-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                <h3 className="text-lg font-bold">Configuring Vision Subsystems</h3>
                <p className="text-xs text-gray-500 mt-2 font-mono">Loading MediaPipe WASM & Landmarker layers...</p>
              </div>
            )}

            {gameStatus === "paused" && (
              <div className="absolute inset-0 bg-gray-950/70 backdrop-blur-sm flex flex-col items-center justify-center text-center">
                <h3 className="text-2xl font-black tracking-widest text-amber-400 mb-2">SYSTEM PAUSED</h3>
                <button
                  onClick={() => setGameStatus("playing")}
                  className="mt-4 px-4 py-2 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-lg text-sm transition"
                >
                  Resume Processing
                </button>
              </div>
            )}

            {gameStatus === "game_over" && (
              <div className="absolute inset-0 bg-red-950/85 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center animate-fade-in">
                <h3 className="text-3xl font-black tracking-wider text-red-500 mb-2">GAME OVER</h3>
                <p className="text-sm text-gray-300 mb-1">Final Score: <span className="font-mono font-bold text-white">{score}</span></p>
                <p className="text-xs text-red-400/80 mb-6 font-mono">Pinch thumb + index tips or tap Space to re-initialize</p>
                <button
                  onClick={triggerGameReset}
                  className="px-5 py-2.5 bg-red-600 hover:bg-red-700 active:scale-95 text-white font-semibold rounded-lg shadow-lg transition flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" /> Reset Execution
                </button>
              </div>
            )}

            {gameStatus === "error" && (
              <div className="absolute inset-0 bg-gray-950 flex flex-col items-center justify-center p-6 text-center">
                <ShieldAlert className="w-12 h-12 text-red-500 mb-4" />
                <h3 className="text-lg font-bold text-red-400">Runtime Failure Exception</h3>
                <p className="text-sm text-gray-400 mt-2 max-w-xs bg-red-950/30 p-3 rounded border border-red-900/40 font-mono text-left text-xs break-words">
                  {errorMessage}
                </p>
                <button
                  onClick={initializeEngine}
                  className="mt-6 px-4 py-2 bg-gray-900 hover:bg-gray-800 text-gray-300 border border-gray-800 rounded-lg text-sm transition"
                >
                  Retry Setup
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Telemetry and Control Feed Right Hand Panel Panel View components */}
        <div className="lg:col-span-5 flex flex-col gap-6 w-full">
          
          {/* Webcam monitoring frame elements panel rendering preview */}
          <div className="glass-panel p-4 flex flex-col items-center bg-gray-900/40">
            <div className="w-full flex justify-between items-center mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-2">
                <Camera className="w-3.5 h-3.5 text-purple-400" /> Webcam Tracking Matrix
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-2xs font-bold font-mono uppercase ${handDetected ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-gray-800 text-gray-500"}`}>
                {handDetected ? "Hand Connected" : "No Input"}
              </span>
            </div>
            
            <div className="relative w-full aspect-video rounded-lg overflow-hidden bg-gray-950 border border-gray-800">
              {/* Invisible native streaming wrapper track element source */}
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="absolute inset-0 w-full h-full object-cover scale-x-[-1] opacity-30"
              />
              {/* Mirrored tracking visualization component layer mapping canvas layout graphs */}
              <canvas
                ref={handCanvasRef}
                width={640}
                height={480}
                className="absolute inset-0 w-full h-full object-cover scale-x-[-1] z-10 pointer-events-none"
              />
              {gameStatus === "idle" && (
                <div className="absolute inset-0 flex items-center justify-center text-gray-600 text-xs font-mono">
                  Awaiting system loop trigger authorization...
                </div>
              )}
            </div>
          </div>

          {/* SML Telemetry Metrics Configuration Grid View Blocks */}
          <div className="glass-panel p-5 bg-gray-900/20">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-4 flex items-center gap-2">
              <Cpu className="w-3.5 h-3.5 text-purple-400" /> Real-Time Telemetry Monitor
            </h4>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-gray-950/50 p-3 rounded-lg border border-gray-900">
                <p className="text-2xs text-gray-500 font-bold uppercase">Classification Vector</p>
                <p className="text-lg font-mono font-bold text-purple-400 mt-0.5 capitalize">
                  {handDetected ? (gestureDirection === "center" ? "Center" : `Move ${gestureDirection}`) : "No hand detected"}
                </p>
              </div>

              <div className="bg-gray-950/50 p-3 rounded-lg border border-gray-900">
                <p className="text-2xs text-gray-500 font-bold uppercase">Accuracy Confidence</p>
                <div className="flex items-center gap-2 mt-0.5">
                  <div className="flex-1 bg-gray-800 h-2 rounded-full overflow-hidden">
                    <div 
                      className="bg-purple-500 h-full transition-all duration-300"
                      style={{ width: `${handDetected ? confidence * 100 : 0}%` }}
                    />
                  </div>
                  <p className="text-sm font-mono font-bold text-white">
                    {handDetected ? `${Math.round(confidence * 100)}%` : "0%"}
                  </p>
                </div>
              </div>

              <div className="bg-gray-950/50 p-3 rounded-lg border border-gray-900">
                <p className="text-2xs text-gray-500 font-bold uppercase">Input Processing Delay</p>
                <p className="text-lg font-mono font-bold text-white mt-0.5 flex items-baseline gap-1">
                  {handDetected ? Math.round(delayMs) : 0} <span className="text-xs text-gray-500 font-normal">ms</span>
                </p>
              </div>

              <div className="bg-gray-950/50 p-3 rounded-lg border border-gray-900">
                <p className="text-2xs text-gray-500 font-bold uppercase">Pipeline Refresh Rate</p>
                <p className="text-lg font-mono font-bold text-white mt-0.5 flex items-baseline gap-1">
                  {fps} <span className="text-xs text-gray-500 font-normal">FPS</span>
                </p>
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-gray-900 flex justify-between text-2xs text-gray-500 font-mono">
              <div className="flex items-center gap-1.5">
                <Zap className="w-3 h-3 text-amber-500" /> Lane speed factor: {speed.toFixed(1)}
              </div>
              <div className="flex items-center gap-1.5">
                <Radio className="w-3 h-3 text-blue-500" /> Stability vector: <span className="text-white capitalize font-bold">{stability}</span>
              </div>
            </div>
          </div>

          {/* Fallback & Processing Interactive Instructions Box block components */}
          <div className="glass-panel p-5 bg-gray-900/10 border-dashed">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3 flex items-center gap-2">
              <CheckCircle className="w-3.5 h-3.5 text-purple-400" /> Operational Matrix Mappings
            </h4>
            <div className="text-xs text-gray-400 space-y-2">
              <p><span className="text-white font-semibold">Horizontal Zone:</span> Shift left/right or align center in camera stream window coordinates framework to switch lanes.</p>
              <p><span className="text-white font-semibold">Vertical Zone Action:</span> Raise index tip above high boundary thresholds to <span className="text-purple-400 font-bold">Jump</span> over lower barriers; lower index tip below low thresholds to <span className="text-purple-400 font-bold">Slide</span> beneath high barriers.</p>
              <p><span className="text-white font-semibold">Keyboard Fallback Handling:</span> Command using <kbd className="bg-gray-800 text-gray-200 px-1 py-0.5 rounded font-mono text-2xs">A</kbd> / <kbd className="bg-gray-800 text-gray-200 px-1 py-0.5 rounded font-mono text-2xs">D</kbd> or arrow key segments anytime.</p>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}