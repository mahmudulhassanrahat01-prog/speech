import { useState, useMemo } from "react";
import {
  useListVoices,
  useGenerateVoiceover,
  useGetVoiceoverStatus,
  getGetVoiceoverStatusQueryKey,
} from "@workspace/api-client-react";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Play, Download, Mic2, AlertCircle, Loader2, RefreshCw, KeyRound } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card } from "@/components/ui/card";

export default function Studio() {
  const [text, setText] = useState("");
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>("");
  const [useCustomVoice, setUseCustomVoice] = useState(false);
  const [customVoiceId, setCustomVoiceId] = useState("");
  const [currentTaskId, setCurrentTaskId] = useState<string | null>(null);

  const activeVoiceId = useCustomVoice ? customVoiceId.trim() : selectedVoiceId;

  // Queries & Mutations
  const { data: voices, isLoading: isLoadingVoices, error: voicesError } = useListVoices();
  const generateVoiceover = useGenerateVoiceover();

  // Polling logic
  const isPolling = !!currentTaskId;
  const { data: statusData } = useGetVoiceoverStatus(currentTaskId || "", {
    query: {
      enabled: isPolling,
      queryKey: getGetVoiceoverStatusQueryKey(currentTaskId || ""),
      refetchInterval: (query) => {
        const state = query.state.data?.status;
        if (state === "completed" || state === "failed") {
          return false;
        }
        return 2000;
      },
    },
  });

  const wordCount = useMemo(() => {
    return text.trim().split(/\s+/).filter((w) => w.length > 0).length;
  }, [text]);

  const charCount = text.length;

  const handleGenerate = () => {
    if (!text.trim() || !activeVoiceId) return;

    generateVoiceover.mutate(
      { data: { text, voiceId: activeVoiceId } },
      {
        onSuccess: (data) => {
          setCurrentTaskId(data.taskId);
        },
      }
    );
  };

  const handleReset = () => {
    setCurrentTaskId(null);
  };

  const isGenerating =
    generateVoiceover.isPending ||
    (statusData && ["pending", "processing", "merging"].includes(statusData.status));

  const isCompleted = statusData?.status === "completed";
  const isFailed = statusData?.status === "failed";

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col font-sans">
      {/* Header */}
      <header className="h-16 border-b border-border/50 glass-panel flex items-center px-6 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-primary/20 flex items-center justify-center border border-primary/30">
            <Mic2 className="w-4 h-4 text-primary" />
          </div>
          <div>
            <h1 className="font-display font-bold tracking-widest text-sm uppercase text-foreground">
              Aura <span className="text-primary glow-text">Studio</span>
            </h1>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-4 text-xs font-mono text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]"></span>
            SYSTEM ONLINE
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto p-6 md:p-8 flex flex-col gap-8">
        {/* Workspace */}
        <div className="flex flex-col gap-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">Audio Generation</h2>
              <p className="text-sm text-muted-foreground">
                Paste your transcript and select a voice model.
              </p>
            </div>

            <div className="w-full md:w-72 flex flex-col gap-2">
              {!useCustomVoice ? (
                <>
                  {isLoadingVoices ? (
                    <div className="h-10 border border-border/50 rounded-md bg-card/50 flex items-center px-3 text-sm text-muted-foreground">
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Loading models...
                    </div>
                  ) : voicesError ? (
                    <div className="h-10 border border-destructive/50 rounded-md bg-destructive/10 flex items-center px-3 text-sm text-destructive">
                      <AlertCircle className="w-4 h-4 mr-2" /> Failed to load
                    </div>
                  ) : (
                    <Select value={selectedVoiceId} onValueChange={setSelectedVoiceId} disabled={!!isGenerating}>
                      <SelectTrigger className="w-full bg-card border-border/50 focus:ring-primary h-10 font-mono text-sm" data-testid="select-voice">
                        <SelectValue placeholder="SELECT VOICE MODEL" />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border/50">
                        {voices?.map((voice) => (
                          <SelectItem key={voice.id} value={voice.id} className="font-mono text-sm">
                            {voice.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <button
                    type="button"
                    onClick={() => setUseCustomVoice(true)}
                    disabled={!!isGenerating}
                    className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground hover:text-primary transition-colors w-fit"
                    data-testid="button-use-custom-voice"
                  >
                    <KeyRound className="w-3 h-3" /> Use custom voice ID
                  </button>
                </>
              ) : (
                <>
                  <div className="relative">
                    <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-primary/60" />
                    <Input
                      placeholder="Paste your ElevenLabs Voice ID..."
                      value={customVoiceId}
                      onChange={(e) => setCustomVoiceId(e.target.value)}
                      disabled={!!isGenerating}
                      className="pl-8 bg-card border-primary/30 focus:border-primary font-mono text-sm h-10 placeholder:text-muted-foreground/50"
                      data-testid="input-custom-voice-id"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => { setUseCustomVoice(false); setCustomVoiceId(""); }}
                    disabled={!!isGenerating}
                    className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground hover:text-primary transition-colors w-fit"
                    data-testid="button-use-preset-voice"
                  >
                    Back to preset voices
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-primary/20 to-primary/0 rounded-lg blur opacity-0 group-hover:opacity-100 transition duration-1000 group-hover:duration-200 pointer-events-none"></div>
            <Card className="relative border-border/50 bg-card overflow-hidden rounded-lg">
              <Textarea
                placeholder="Enter transcript here..."
                className="min-h-[400px] w-full resize-y bg-transparent border-0 focus-visible:ring-0 p-6 text-base leading-relaxed text-foreground placeholder:text-muted-foreground/50 font-sans"
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={isGenerating || isCompleted}
                data-testid="input-transcript"
              />
              <div className="bg-background/50 border-t border-border/50 px-6 py-3 flex items-center justify-between">
                <div className="flex gap-6 font-mono text-xs text-muted-foreground">
                  <span>CHARACTERS: <span className="text-foreground">{charCount}</span></span>
                  <span>WORDS: <span className="text-foreground">{wordCount}</span></span>
                </div>
              </div>
            </Card>
          </div>

          {/* Action Area */}
          <div className="flex flex-col items-center pt-4">
            {!isGenerating && !isCompleted && !isFailed && (
              <Button
                size="lg"
                className="w-full md:w-auto min-w-[240px] h-14 bg-primary text-primary-foreground hover:bg-primary/90 font-display uppercase tracking-widest text-sm glow-border transition-all duration-300"
                onClick={handleGenerate}
                disabled={!text.trim() || !activeVoiceId || generateVoiceover.isPending}
                data-testid="button-generate"
              >
                {generateVoiceover.isPending ? (
                  <>
                    <Loader2 className="w-5 h-5 mr-3 animate-spin" /> Initiating...
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5 mr-3 fill-current" /> Generate Audio
                  </>
                )}
              </Button>
            )}

            {isGenerating && statusData && (
              <Card className="w-full max-w-xl p-8 bg-card border-primary/30 glow-border flex flex-col items-center text-center gap-6 animate-in fade-in zoom-in-95 duration-500">
                <div className="relative w-16 h-16 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full border-2 border-primary/20 border-t-primary animate-spin"></div>
                  <Mic2 className="w-6 h-6 text-primary animate-pulse" />
                </div>
                
                <div className="space-y-2 w-full">
                  <h3 className="font-display uppercase tracking-widest text-sm text-primary">
                    {statusData.status === "pending" && "Queued"}
                    {statusData.status === "processing" && "Synthesizing Audio"}
                    {statusData.status === "merging" && "Mastering Output"}
                  </h3>
                  <p className="font-mono text-xs text-muted-foreground h-4">
                    {statusData.message || "Processing..."}
                  </p>
                </div>

                <div className="w-full space-y-2">
                  <Progress value={statusData.progress} className="h-1.5 bg-secondary" />
                  <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
                    <span>{statusData.progress}%</span>
                    {statusData.totalChunks && (
                      <span>CHUNK {statusData.currentChunk} / {statusData.totalChunks}</span>
                    )}
                  </div>
                </div>
              </Card>
            )}

            {isCompleted && statusData && (
              <Card className="w-full max-w-2xl p-8 bg-card border-green-500/30 flex flex-col gap-6 animate-in slide-in-from-bottom-4 duration-500">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-xl font-semibold text-foreground flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-green-500"></span>
                      Render Complete
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      Audio has been successfully generated and mastered.
                    </p>
                  </div>
                  <Button variant="outline" size="icon" onClick={handleReset} title="New Session">
                    <RefreshCw className="w-4 h-4" />
                  </Button>
                </div>

                {statusData.usedFallback && statusData.fallbackWarning && (
                  <div className="flex items-start gap-2.5 rounded-md border border-yellow-500/30 bg-yellow-500/10 px-4 py-3">
                    <AlertCircle className="w-4 h-4 text-yellow-500 mt-0.5 shrink-0" />
                    <p className="text-xs text-yellow-400/90 font-mono leading-relaxed">
                      {statusData.fallbackWarning}
                    </p>
                  </div>
                )}

                <div className="bg-background rounded-md p-4 border border-border/50 flex flex-col items-center justify-center min-h-[120px]">
                  {statusData.downloadUrl && (
                    <audio
                      controls
                      className="w-full outline-none [&::-webkit-media-controls-panel]:bg-card [&::-webkit-media-controls-current-time-display]:text-foreground [&::-webkit-media-controls-time-remaining-display]:text-foreground"
                      src={statusData.downloadUrl}
                      data-testid="audio-player"
                    />
                  )}
                </div>

                <div className="flex justify-end">
                  {statusData.downloadUrl && (
                    <Button
                      asChild
                      className="bg-foreground text-background hover:bg-foreground/90 font-medium"
                      data-testid="button-download"
                    >
                      <a href={statusData.downloadUrl} download>
                        <Download className="w-4 h-4 mr-2" /> Download MP3
                      </a>
                    </Button>
                  )}
                </div>
              </Card>
            )}

            {isFailed && statusData && (
              <Alert variant="destructive" className="w-full max-w-xl bg-destructive/10 border-destructive/20 text-destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle className="font-semibold">Render Failed</AlertTitle>
                <AlertDescription className="mt-2 flex flex-col gap-4">
                  <p>{statusData.error || statusData.message || "An unknown error occurred during generation."}</p>
                  <Button variant="outline" className="w-fit border-destructive/30 hover:bg-destructive/20 text-destructive" onClick={handleReset}>
                    Try Again
                  </Button>
                </AlertDescription>
              </Alert>
            )}

            {/* General Error */}
            {generateVoiceover.isError && !statusData && (
              <Alert variant="destructive" className="w-full max-w-xl bg-destructive/10 border-destructive/20 text-destructive mt-4">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Connection Error</AlertTitle>
                <AlertDescription>
                  {generateVoiceover.error?.message || "Failed to initiate generation. Please try again."}
                </AlertDescription>
              </Alert>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
