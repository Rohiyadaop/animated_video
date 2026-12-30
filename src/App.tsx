/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { auth, signInWithGoogle, signOut, db, Story, Character, OperationType, handleFirestoreError } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, query, where, orderBy, onSnapshot, addDoc, serverTimestamp, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { Plus, LogOut, BookOpen, User as UserIcon, Sparkles, Image as ImageIcon, Trash2, ChevronRight, Loader2, Film, AlertCircle, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { suggestCharacters, generateSceneImage } from './services/aiService';
import { DubbingStudio } from './components/DubbingStudio';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [stories, setStories] = useState<Story[]>([]);
  const [selectedStory, setSelectedStory] = useState<Story | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [projectView, setProjectView] = useState<'script' | 'dubbing'>('script');
  const [loading, setLoading] = useState(true);

  // Form State
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [characters, setCharacters] = useState<Character[]>([]);
  const [isGeneratingCharacters, setIsGeneratingCharacters] = useState(false);
  const [isGeneratingScene, setIsGeneratingScene] = useState(false);
  const [storyboardError, setStoryboardError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!user) {
      setStories([]);
      return;
    }

    const q = query(
      collection(db, 'stories'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const storyData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      } as Story));
      setStories(storyData);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'stories');
    });

    return () => unsubscribe();
  }, [user]);

  const handleCreateNew = () => {
    setTitle('');
    setContent('');
    setCharacters([]);
    setSelectedStory(null);
    setIsEditing(true);
  };

  const handleSaveStory = async () => {
    if (!user || !title || !content) return;

    try {
      if (selectedStory) {
        const storyRef = doc(db, 'stories', selectedStory.id);
        await updateDoc(storyRef, {
          title,
          content,
          characters,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'stories'), {
          userId: user.uid,
          title,
          content,
          characters,
          scenes: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setIsEditing(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'stories');
    }
  };

  const handleSuggest = async () => {
    if (!content) return;
    setIsGeneratingCharacters(true);
    try {
      const suggested = await suggestCharacters(content);
      const withIds = suggested.map((s: any) => ({ ...s, id: Math.random().toString(36).substr(2, 9) }));
      setCharacters(withIds);
    } finally {
      setIsGeneratingCharacters(false);
    }
  };

  const handleDeleteStory = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Are you sure?')) return;
    try {
      await deleteDoc(doc(db, 'stories', id));
      if (selectedStory?.id === id) setSelectedStory(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `stories/${id}`);
    }
  };

  const handleGenerateScene = async (text: string) => {
    if (!selectedStory) return;
    setStoryboardError(null);
    setIsGeneratingScene(true);

    let imageUrl: string | null = null;
    try {
      imageUrl = await generateSceneImage(text, selectedStory.characters);
    } catch (error) {
      setStoryboardError(
        error instanceof Error ? error.message : 'Unable to generate scene visual right now.'
      );
      setIsGeneratingScene(false);
      return;
    }

    if (imageUrl) {
      try {
        const storyRef = doc(db, 'stories', selectedStory.id);
        const newScene = {
          id: Math.random().toString(36).substr(2, 9),
          text,
          imageUrl,
          createdAt: new Date().toISOString(),
        };
        await updateDoc(storyRef, {
          scenes: [...selectedStory.scenes, newScene],
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `stories/${selectedStory.id}`);
      }
    }
    setIsGeneratingScene(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-orange-500 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#050505] text-white flex flex-col items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center space-y-6 max-w-2xl"
        >
          <h1 className="text-6xl md:text-8xl font-black uppercase tracking-tighter leading-none">
            Anime <span className="text-orange-500">Story</span> Studio
          </h1>
          <p className="text-neutral-400 text-lg md:text-xl font-medium max-w-lg mx-auto">
            Bring your stories to life with AI-powered anime character styling and visualization.
          </p>
          <button
            onClick={signInWithGoogle}
            className="px-8 py-4 bg-orange-600 hover:bg-orange-500 text-white font-bold rounded-full transition-all transform hover:scale-105 active:scale-95 flex items-center gap-3 mx-auto"
          >
            <Sparkles className="w-5 h-5" />
            Sign in with Google to Start Creating
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#E4E3E0] text-[#141414] font-sans selection:bg-orange-500 selection:text-white flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-80 border-b md:border-b-0 md:border-r border-[#141414] bg-[#E4E3E0] z-10">
        <div className="p-6 border-b border-[#141414] flex items-center justify-between">
          <div className="font-black uppercase text-xl leading-none">
            Anime <br /> Studio
          </div>
          <button 
            onClick={() => signOut()}
            className="p-2 hover:bg-[#141414] hover:text-[#E4E3E0] rounded-full transition-colors"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4">
          <button
            onClick={handleCreateNew}
            disabled={stories.length >= 10}
            className="w-full flex items-center justify-between p-4 bg-[#141414] text-[#E4E3E0] font-bold uppercase text-sm tracking-widest hover:bg-orange-600 transition-colors rounded-lg mb-6 disabled:opacity-50 disabled:hover:bg-[#141414]"
          >
            <span>{stories.length >= 10 ? 'Limit Reached' : 'New Story'}</span>
            <Plus className="w-5 h-5" />
          </button>

          <div className="space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40 mb-2 px-2">
              Your Stories {stories.length}/10
            </div>
            {stories.map(story => (
              <button
                key={story.id}
                onClick={() => {
                  setSelectedStory(story);
                  setIsEditing(false);
                }}
                className={`w-full group text-left p-4 rounded-lg flex items-center justify-between transition-all ${
                  selectedStory?.id === story.id && !isEditing
                    ? 'bg-orange-500 text-white'
                    : 'hover:bg-[#141414]/5'
                }`}
              >
                <div className="truncate pr-4">
                  <div className="font-bold text-sm truncate uppercase tracking-tight">{story.title}</div>
                  <div className={`text-[10px] opacity-60 font-mono ${selectedStory?.id === story.id && !isEditing ? 'text-white' : ''}`}>
                    {story.characters.length} CHARACTERS
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Trash2 
                    className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity hover:text-red-500" 
                    onClick={(e) => handleDeleteStory(story.id, e)}
                  />
                  <ChevronRight className="w-4 h-4" />
                </div>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto bg-white">
        <AnimatePresence mode="wait">
          {isEditing ? (
            <motion.div
              key="editor"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="p-8 max-w-4xl mx-auto"
            >
              <div className="space-y-12">
                <header className="space-y-4">
                  <div className="text-xs font-bold uppercase tracking-widest text-orange-600">Story Creator</div>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Enter Story Title..."
                    className="text-4xl md:text-6xl font-black uppercase tracking-tighter w-full border-none focus:ring-0 p-0 placeholder:text-neutral-200"
                  />
                </header>

                <section className="space-y-4">
                  <label className="text-xs font-bold uppercase tracking-widest opacity-40">The Narrative</label>
                  <textarea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Tell your anime story here..."
                    className="w-full h-48 md:h-64 p-6 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-orange-500 text-lg leading-relaxed resize-none"
                  />
                  <div className="flex justify-end">
                    <button
                      onClick={handleSuggest}
                      disabled={!content || isGeneratingCharacters}
                      className="flex items-center gap-2 px-6 py-2 bg-[#141414] text-white rounded-full text-xs font-bold uppercase tracking-widest hover:bg-orange-600 transition-colors disabled:opacity-50"
                    >
                      {isGeneratingCharacters ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      Suggest Characters
                    </button>
                  </div>
                </section>

                <section className="space-y-6">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-widest opacity-40">Cast & Style</label>
                    <button 
                      onClick={() => setCharacters([...characters, { id: Math.random().toString(36).substr(2, 9), name: '', description: '', artStyle: 'Modern Shonen' }])}
                      className="text-xs font-bold uppercase tracking-widest text-orange-600 hover:underline"
                    >
                      + Add Character
                    </button>
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {characters.map((char, idx) => (
                      <div key={char.id} className="p-6 bg-neutral-50 rounded-2xl border border-neutral-100 space-y-4">
                        <div className="flex items-center justify-between">
                          <input
                            value={char.name}
                            onChange={(e) => {
                              const newChars = [...characters];
                              newChars[idx].name = e.target.value;
                              setCharacters(newChars);
                            }}
                            placeholder="Character Name"
                            className="bg-transparent border-none p-0 focus:ring-0 font-bold uppercase"
                          />
                          <button onClick={() => setCharacters(characters.filter(c => c.id !== char.id))}>
                            <Trash2 className="w-4 h-4 text-red-500 opacity-40 hover:opacity-100" />
                          </button>
                        </div>
                        <textarea
                          value={char.description}
                          onChange={(e) => {
                            const newChars = [...characters];
                            newChars[idx].description = e.target.value;
                            setCharacters(newChars);
                          }}
                          placeholder="Visual description..."
                          className="w-full bg-transparent border-none p-0 focus:ring-0 text-sm resize-none h-20"
                        />
                        <select
                          value={char.artStyle}
                          onChange={(e) => {
                            const newChars = [...characters];
                            newChars[idx].artStyle = e.target.value;
                            setCharacters(newChars);
                          }}
                          className="w-full bg-white border border-neutral-200 rounded-lg p-2 text-xs font-bold uppercase tracking-widest appearance-none cursor-pointer"
                        >
                          {["Studio Ghibli", "Makoto Shinkai", "Retro 90s Anime", "Cyberpunk", "Modern Shonen", "Classic 80s Anime", "Samurai Style", "Magical Girl"].map(s => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </section>

                <div className="flex gap-4 pt-8">
                  <button
                    onClick={handleSaveStory}
                    className="flex-1 py-4 bg-orange-600 text-white font-black uppercase tracking-widest rounded-xl hover:bg-orange-500 transition-colors shadow-lg shadow-orange-500/20"
                  >
                    Save & Finish Studio
                  </button>
                  <button
                    onClick={() => setIsEditing(false)}
                    className="px-8 py-4 bg-neutral-200 text-neutral-600 font-bold uppercase tracking-widest rounded-xl hover:bg-neutral-300 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </motion.div>
          ) : selectedStory ? (
            <motion.div
              key="viewer"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              className="h-full flex flex-col"
            >
              <div className="p-6 md:p-8 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-3xl font-black uppercase tracking-tighter">{selectedStory.title}</h2>
                  <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-neutral-400">Project View</div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center p-1 bg-neutral-100 rounded-full">
                    <button
                      onClick={() => setProjectView('script')}
                      className={`px-4 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all cursor-pointer ${
                        projectView === 'script'
                          ? 'bg-[#141414] text-white'
                          : 'text-neutral-600 hover:text-[#141414]'
                      }`}
                    >
                      Script & Board
                    </button>
                    <button
                      onClick={() => setProjectView('dubbing')}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all cursor-pointer ${
                        projectView === 'dubbing'
                          ? 'bg-orange-600 text-white'
                          : 'text-neutral-600 hover:text-orange-600'
                      }`}
                    >
                      <Film className="w-3.5 h-3.5" />
                      Dubbing Video (HI/EN)
                    </button>
                  </div>
                  <button
                    onClick={() => {
                      setTitle(selectedStory.title);
                      setContent(selectedStory.content);
                      setCharacters(selectedStory.characters);
                      setIsEditing(true);
                    }}
                    className="px-4 py-2 border border-[#141414] rounded-full text-xs font-bold uppercase tracking-widest hover:bg-[#141414] hover:text-white transition-all cursor-pointer"
                  >
                    Edit Script
                  </button>
                </div>
              </div>

              {projectView === 'dubbing' ? (
                <div className="flex-1 overflow-auto bg-white">
                  <DubbingStudio story={selectedStory} />
                </div>
              ) : (
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-2">
                {/* Script & Scenes */}
                <div className="p-8 space-y-12 border-r border-neutral-100 overflow-auto">
                  <section className="space-y-6">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-orange-600">The Script</div>
                    <div className="prose prose-neutral max-w-none">
                      <p className="text-xl leading-relaxed text-neutral-800 italic font-serif">
                        "{selectedStory.content}"
                      </p>
                    </div>
                  </section>

                  <section className="space-y-6">
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] font-bold uppercase tracking-widest text-orange-600">Storyboard ({selectedStory.scenes.length})</div>
                      <button 
                        disabled={isGeneratingScene}
                        onClick={() => {
                          const text = prompt('Enter scene description:');
                          if (text) handleGenerateScene(text);
                        }}
                        className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#141414] hover:text-orange-600 disabled:opacity-50"
                      >
                        {isGeneratingScene ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                        {isGeneratingScene ? 'Generating...' : 'Generate Visual'}
                      </button>
                    </div>

                    {storyboardError && (
                      <div className="flex items-start justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                          <span>{storyboardError}</span>
                        </div>
                        <button
                          onClick={() => setStoryboardError(null)}
                          className="p-1 hover:bg-amber-100 rounded-lg transition-colors shrink-0"
                          aria-label="Dismiss notice"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    <div className="space-y-8">
                      {selectedStory.scenes.map((scene) => (
                        <div key={scene.id} className="space-y-4">
                          <div className="aspect-video relative rounded-3xl overflow-hidden bg-neutral-100 border border-neutral-100 shadow-xl group">
                            <img 
                              src={scene.imageUrl} 
                              alt={scene.text}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-6">
                              <p className="text-white text-sm font-medium leading-tight">{scene.text}</p>
                            </div>
                          </div>
                          <div className="text-xs font-mono text-neutral-400 text-center uppercase tracking-widest">
                            Scene Captured {new Date(scene.createdAt).toLocaleTimeString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                {/* Character Profile Sidebar */}
                <div className="bg-neutral-50 p-8 space-y-8 overflow-auto">
                   <div className="text-[10px] font-bold uppercase tracking-widest text-orange-600">Character Manifest</div>
                   <div className="space-y-4">
                    {selectedStory.characters.map((char) => (
                      <div key={char.id} className="p-6 bg-white rounded-3xl border border-neutral-100 shadow-sm space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="font-black uppercase text-xl leading-none">{char.name}</h3>
                          <span className="text-[9px] px-2 py-1 bg-orange-100 text-orange-600 rounded-full font-bold uppercase tracking-widest">
                            {char.artStyle}
                          </span>
                        </div>
                        <p className="text-sm text-neutral-500 leading-relaxed">
                          {char.description}
                        </p>
                      </div>
                    ))}
                   </div>
                </div>
              </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="h-full flex items-center justify-center p-12 text-center"
            >
              <div className="space-y-6 max-w-sm">
                <div className="w-20 h-20 bg-neutral-100 rounded-full flex items-center justify-center mx-auto text-neutral-300">
                  <BookOpen className="w-10 h-10" />
                </div>
                <h3 className="text-2xl font-black uppercase tracking-tighter">No Story Selected</h3>
                <p className="text-neutral-400 text-sm">
                  Select an existing project from the sidebar or start a new anime journey.
                </p>
                <button
                  onClick={handleCreateNew}
                  className="px-8 py-3 bg-[#141414] text-white font-bold uppercase text-xs tracking-widest rounded-full hover:bg-orange-600 transition-colors"
                >
                  Create Your First Story
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
