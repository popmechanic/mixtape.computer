import React, { useState, useRef, useEffect } from "react";
import { useFireproof } from "use-fireproof";

export default function App() {
  const { database, useLiveQuery, useDocument } = useFireproof("mixtape-computer-db");

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [showCopied, setShowCopied] = useState(false);
  const [editingTrack, setEditingTrack] = useState(null);
  const audioRef = useRef(null);
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);

  // Mixtape metadata
  const { doc: mixtape, merge: mergeMixtape, save: saveMixtape } = useDocument({
    _id: "mixtape:main",
    name: "My Mixtape",
    description: "Made with love",
    coverImage: null,
    type: "mixtape"
  });

  // Tracks
  const { docs: tracks } = useLiveQuery("type", { key: "track" });
  const sortedTracks = [...tracks].sort((a, b) => (a.order || 0) - (b.order || 0));
  const currentTrack = sortedTracks[currentTrackIndex];

  useEffect(() => {
    if (audioRef.current && currentTrack?.audioData) {
      audioRef.current.src = currentTrack.audioData;
      if (isPlaying) audioRef.current.play();
    }
  }, [currentTrackIndex, currentTrack?.audioData]);

  const handleFileUpload = async (files) => {
    for (const file of files) {
      if (file.type.startsWith("audio/")) {
        const reader = new FileReader();
        reader.onload = async (e) => {
          await database.put({
            type: "track",
            name: file.name.replace(/\.[^/.]+$/, ""),
            artist: "Unknown Artist",
            audioData: e.target.result,
            coverImage: null,
            order: sortedTracks.length,
            createdAt: Date.now()
          });
        };
        reader.readAsDataURL(file);
      }
    }
  };

  const handleImageUpload = async (file, trackId = null) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      if (trackId) {
        const track = tracks.find(t => t._id === trackId);
        if (track) {
          await database.put({ ...track, coverImage: e.target.result });
        }
      } else {
        mergeMixtape({ coverImage: e.target.result });
        saveMixtape();
      }
    };
    reader.readAsDataURL(file);
  };

  const playTrack = (index) => {
    setCurrentTrackIndex(index);
    setIsPlaying(true);
    if (audioRef.current) {
      audioRef.current.play();
    }
  };

  const togglePlay = () => {
    if (!currentTrack) return;
    if (isPlaying) {
      audioRef.current?.pause();
    } else {
      audioRef.current?.play();
    }
    setIsPlaying(!isPlaying);
  };

  const nextTrack = () => {
    if (currentTrackIndex < sortedTracks.length - 1) {
      setCurrentTrackIndex(currentTrackIndex + 1);
    }
  };

  const prevTrack = () => {
    if (currentTrackIndex > 0) {
      setCurrentTrackIndex(currentTrackIndex - 1);
    }
  };

  const copyShareLink = () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}`;
    navigator.clipboard.writeText(shareUrl);
    setShowCopied(true);
    setTimeout(() => setShowCopied(false), 2000);
  };

  const updateTrack = async (trackId, updates) => {
    const track = tracks.find(t => t._id === trackId);
    if (track) {
      await database.put({ ...track, ...updates });
    }
  };

  const deleteTrack = async (trackId) => {
    await database.del(trackId);
    if (currentTrackIndex >= sortedTracks.length - 1) {
      setCurrentTrackIndex(Math.max(0, currentTrackIndex - 1));
    }
  };

  return (
    <div className="min-h-screen bg-[oklch(0.12_0.03_30)] text-[oklch(0.95_0.01_90)] p-4 md:p-8">
      <audio
        ref={audioRef}
        onEnded={nextTrack}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />

      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <header className="text-center mb-8">
          <h1 className="text-4xl md:text-5xl font-black tracking-tight mb-2"
              style={{ fontFamily: "system-ui" }}>
            📼 mixtape.computer
          </h1>
          <p className="text-[oklch(0.7_0.02_30)] text-sm">make it. share it. feel it.</p>
        </header>

        {/* Cassette Tape Visual */}
        <div className="relative bg-[oklch(0.92_0.04_85)] rounded-2xl p-6 mb-6 shadow-2xl border-4 border-[oklch(0.25_0.03_30)]">
          {/* Cassette Label */}
          <div className="bg-white rounded-lg p-4 mb-4 border-2 border-[oklch(0.8_0.02_90)]">
            <input
              type="text"
              value={mixtape.name}
              onChange={(e) => mergeMixtape({ name: e.target.value })}
              onBlur={saveMixtape}
              className="w-full text-2xl font-bold text-center bg-transparent text-[oklch(0.2_0.02_30)] outline-none"
              placeholder="Name your mixtape..."
            />
            <input
              type="text"
              value={mixtape.description}
              onChange={(e) => mergeMixtape({ description: e.target.value })}
              onBlur={saveMixtape}
              className="w-full text-sm text-center bg-transparent text-[oklch(0.4_0.02_30)] outline-none mt-1"
              placeholder="Add a description..."
            />
          </div>

          {/* Tape Reels */}
          <div className="flex justify-center items-center gap-8 py-4">
            <div className={`w-20 h-20 rounded-full bg-[oklch(0.35_0.08_50)] border-4 border-[oklch(0.25_0.05_40)] flex items-center justify-center ${isPlaying ? 'animate-spin' : ''}`}
                 style={{ animationDuration: '2s' }}>
              <div className="w-8 h-8 rounded-full bg-[oklch(0.2_0.03_30)]"></div>
            </div>
            <div className="flex-1 h-2 bg-[oklch(0.35_0.08_50)] rounded-full max-w-[100px]"></div>
            <div className={`w-20 h-20 rounded-full bg-[oklch(0.35_0.08_50)] border-4 border-[oklch(0.25_0.05_40)] flex items-center justify-center ${isPlaying ? 'animate-spin' : ''}`}
                 style={{ animationDuration: '2s' }}>
              <div className="w-8 h-8 rounded-full bg-[oklch(0.2_0.03_30)]"></div>
            </div>
          </div>

          {/* Now Playing */}
          {currentTrack && (
            <div className="text-center text-[oklch(0.3_0.02_30)] text-sm mt-2">
              <span className="font-semibold">{currentTrack.name}</span>
              <span className="mx-2">•</span>
              <span className="opacity-70">{currentTrack.artist}</span>
            </div>
          )}

          {/* Playback Controls */}
          <div className="flex justify-center items-center gap-4 mt-4">
            <button
              onClick={prevTrack}
              className="w-12 h-12 rounded-full bg-[oklch(0.2_0.02_30)] text-white flex items-center justify-center hover:bg-[oklch(0.3_0.02_30)] transition-all active:scale-95"
            >
              ⏮
            </button>
            <button
              onClick={togglePlay}
              className="w-16 h-16 rounded-full bg-[oklch(0.65_0.2_25)] text-white flex items-center justify-center text-2xl hover:bg-[oklch(0.55_0.2_25)] transition-all active:scale-95 shadow-lg"
            >
              {isPlaying ? '⏸' : '▶'}
            </button>
            <button
              onClick={nextTrack}
              className="w-12 h-12 rounded-full bg-[oklch(0.2_0.02_30)] text-white flex items-center justify-center hover:bg-[oklch(0.3_0.02_30)] transition-all active:scale-95"
            >
              ⏭
            </button>
          </div>
        </div>

        {/* Drop Zone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFileUpload(Array.from(e.dataTransfer.files));
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`border-4 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all mb-6
            ${isDragging
              ? 'border-[oklch(0.65_0.2_25)] bg-[oklch(0.65_0.2_25)]/10 scale-105'
              : 'border-[oklch(0.4_0.02_30)] hover:border-[oklch(0.65_0.2_25)] hover:bg-[oklch(0.2_0.02_30)]'
            }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            multiple
            className="hidden"
            onChange={(e) => handleFileUpload(Array.from(e.target.files))}
          />
          <div className="text-4xl mb-2">🎵</div>
          <p className="font-bold text-lg">Drop MP3s here</p>
          <p className="text-sm text-[oklch(0.6_0.02_30)]">or click to browse</p>
        </div>

        {/* Track List */}
        {sortedTracks.length > 0 && (
          <div className="bg-[oklch(0.18_0.02_30)] rounded-2xl p-4 mb-6">
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
              <span>🎶</span> Tracks ({sortedTracks.length})
            </h2>
            <div className="space-y-2">
              {sortedTracks.map((track, index) => (
                <div
                  key={track._id}
                  className={`flex items-center gap-3 p-3 rounded-xl transition-all cursor-pointer
                    ${currentTrackIndex === index && isPlaying
                      ? 'bg-[oklch(0.65_0.2_25)]/20 ring-2 ring-[oklch(0.65_0.2_25)]'
                      : 'bg-[oklch(0.22_0.02_30)] hover:bg-[oklch(0.28_0.02_30)]'
                    }`}
                  onClick={() => playTrack(index)}
                >
                  {/* Track Number / Playing Indicator */}
                  <div className="w-8 h-8 rounded-lg bg-[oklch(0.3_0.02_30)] flex items-center justify-center text-sm font-bold">
                    {currentTrackIndex === index && isPlaying ? (
                      <span className="animate-pulse">♪</span>
                    ) : (
                      index + 1
                    )}
                  </div>

                  {/* Cover Art */}
                  <div
                    className="w-12 h-12 rounded-lg bg-[oklch(0.35_0.08_50)] flex items-center justify-center overflow-hidden cursor-pointer hover:ring-2 hover:ring-[oklch(0.65_0.2_25)]"
                    onClick={(e) => {
                      e.stopPropagation();
                      const input = document.createElement('input');
                      input.type = 'file';
                      input.accept = 'image/*';
                      input.onchange = (e) => handleImageUpload(e.target.files[0], track._id);
                      input.click();
                    }}
                  >
                    {track.coverImage ? (
                      <img src={track.coverImage} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xl">🖼</span>
                    )}
                  </div>

                  {/* Track Info */}
                  <div className="flex-1 min-w-0">
                    {editingTrack === track._id ? (
                      <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={track.name}
                          onChange={(e) => updateTrack(track._id, { name: e.target.value })}
                          className="w-full bg-[oklch(0.15_0.02_30)] rounded px-2 py-1 text-sm font-semibold"
                          placeholder="Song name"
                        />
                        <input
                          type="text"
                          value={track.artist}
                          onChange={(e) => updateTrack(track._id, { artist: e.target.value })}
                          className="w-full bg-[oklch(0.15_0.02_30)] rounded px-2 py-1 text-xs text-[oklch(0.6_0.02_30)]"
                          placeholder="Artist"
                        />
                      </div>
                    ) : (
                      <>
                        <p className="font-semibold truncate">{track.name}</p>
                        <p className="text-sm text-[oklch(0.6_0.02_30)] truncate">{track.artist}</p>
                      </>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => setEditingTrack(editingTrack === track._id ? null : track._id)}
                      className="w-8 h-8 rounded-lg bg-[oklch(0.3_0.02_30)] hover:bg-[oklch(0.4_0.02_30)] flex items-center justify-center text-sm"
                    >
                      ✏️
                    </button>
                    <button
                      onClick={() => deleteTrack(track._id)}
                      className="w-8 h-8 rounded-lg bg-[oklch(0.3_0.02_30)] hover:bg-red-500/50 flex items-center justify-center text-sm"
                    >
                      🗑
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Share Button */}
        <div className="text-center">
          <button
            onClick={copyShareLink}
            className="px-8 py-4 bg-[oklch(0.65_0.2_25)] hover:bg-[oklch(0.55_0.2_25)] rounded-full font-bold text-lg transition-all active:scale-95 shadow-lg inline-flex items-center gap-2"
          >
            {showCopied ? (
              <>✨ Link Copied!</>
            ) : (
              <>🔗 Share Mixtape</>
            )}
          </button>
          <p className="text-sm text-[oklch(0.5_0.02_30)] mt-3">
            Share your mixtape with friends!
          </p>
        </div>

        {/* Footer */}
        <footer className="text-center mt-12 text-[oklch(0.4_0.02_30)] text-sm">
          <p>Made with 💿 at mixtape.computer</p>
        </footer>
      </div>

      {/* Copied Toast */}
      {showCopied && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 bg-[oklch(0.65_0.2_25)] text-white px-6 py-3 rounded-full font-bold shadow-2xl animate-bounce">
          ✨ Link copied to clipboard!
        </div>
      )}
    </div>
  );
}
