import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, Settings2, Trash2 } from 'lucide-react';
import { YearBookAnimatedCover } from '@/components/gallery/YearBookAnimatedCover';
import type { CustomAlbumBookInput } from '@/components/gallery/YearlyAlbumBookModal';
import { useQueryClient } from '@tanstack/react-query';
import { hoverIntent, prefetchAlbumBook } from '@/components/gallery/bookPrefetch';
import { Badge } from '@/components/ui/badge';

export interface BookshelfAlbumItem {
  id: string;
  title: string;
  description?: string;
  coverMediaId?: string;
  itemCount: number;
  isAutoSynced?: boolean;
  updatedAt: string;
}

function getBooksPerShelf(): number {
  if (typeof window === 'undefined') return 5;
  const w = window.innerWidth;
  if (w >= 1280) return 5;
  if (w >= 768) return 4;
  if (w >= 520) return 3;
  return 2;
}

export interface BookOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function AlbumsBookshelfView({
  albums,
  onOpenBook,
  onManageAlbum,
  onDeleteAlbum,
}: {
  albums: BookshelfAlbumItem[];
  onOpenBook: (album: CustomAlbumBookInput, originRect?: BookOriginRect) => void;
  onManageAlbum: (albumId: string) => void;
  onDeleteAlbum: (albumId: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const [perShelf, setPerShelf] = useState(getBooksPerShelf);

  useEffect(() => {
    const onResize = () => setPerShelf(getBooksPerShelf());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const shelves = useMemo(() => {
    const rows: BookshelfAlbumItem[][] = [];
    for (let i = 0; i < albums.length; i += perShelf) {
      rows.push(albums.slice(i, i + perShelf));
    }
    return rows;
  }, [albums, perShelf]);

  return (
    <div className="relative overflow-hidden rounded-3xl border border-[#c9b38c]/40 dark:border-[#3d291a] bg-gradient-to-b from-[#f5ebe0] via-[#efe1d1] to-[#e4d0ba] dark:from-[#1b1410] dark:via-[#150f0c] dark:to-[#100b08] p-4 sm:p-8 shadow-xl">
      {/* Cozy home room ambient lamp light */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-64 w-[36rem] rounded-full bg-amber-300/30 dark:bg-amber-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 inset-x-0 h-28 bg-gradient-to-t from-black/15 dark:from-black/40 to-transparent"
      />

      {/* 3D Wooden Bookcase Frame */}
      <div className="relative mx-auto max-w-6xl rounded-2xl border-[10px] sm:border-[14px] border-[#5c3a21] dark:border-[#3d2414] bg-gradient-to-b from-[#331e11] via-[#2b190e] to-[#23140b] shadow-[inset_0_16px_40px_rgba(0,0,0,0.65),0_24px_60px_rgba(0,0,0,0.4)] pt-6 sm:pt-8">
        {/* Top crown molding highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-2 bg-gradient-to-b from-amber-200/15 to-transparent"
        />

        <div className="space-y-8 sm:space-y-10">
          {shelves.map((row, shelfIdx) => (
            <div key={shelfIdx} className="relative">
              {/* Books standing on this shelf */}
              <div className="relative z-10 flex items-end justify-center sm:justify-start gap-5 sm:gap-7 px-4 sm:px-8 pb-2">
                {row.map((album, idxInRow) => {
                  const globalIdx = shelfIdx * perShelf + idxInRow;
                  const titleSeed = album.title.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
                  const lean = idxInRow % 3 === 0 ? -1.2 : idxInRow % 3 === 2 ? 1.1 : 0;

                  return (
                    <motion.div
                      key={album.id}
                      initial={reducedMotion ? false : { opacity: 0, y: 16, rotate: lean }}
                      animate={{ opacity: 1, y: 0, rotate: lean }}
                      transition={{ duration: 0.32, delay: Math.min(globalIdx * 0.04, 0.25) }}
                      whileHover={
                        reducedMotion
                          ? undefined
                          : {
                              y: -12,
                              rotate: 0,
                              rotateY: -18,
                              scale: 1.05,
                              transition: { type: 'spring', stiffness: 280, damping: 20 },
                            }
                      }
                      style={{
                        transformStyle: 'preserve-3d',
                        transformOrigin: 'left center',
                        perspective: 1200,
                      }}
                      className="group relative w-32 sm:w-40 md:w-44 shrink-0"
                    >
                      {/* Contact shadow resting on the wooden shelf */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-2 inset-x-1 h-3 rounded-full bg-black/55 blur-sm transition-all duration-300 group-hover:scale-90 group-hover:opacity-40"
                      />

                      {/* Layered paper page thickness on right edge */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-2 -right-1.5 w-2 rounded-r-md bg-stone-200 dark:bg-stone-700 border border-l-0 border-black/15 transition-transform duration-300 group-hover:translate-x-1"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-3 -right-2.5 w-2 rounded-r-md bg-stone-100 dark:bg-stone-800 border border-l-0 border-black/15 transition-transform duration-300 group-hover:translate-x-2"
                      />

                      <button
                        type="button"
                        {...hoverIntent(() => prefetchAlbumBook(queryClient, album.id))}
                        onPointerDown={() => prefetchAlbumBook(queryClient, album.id)}
                        onFocus={() => prefetchAlbumBook(queryClient, album.id)}
                        onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          onOpenBook(
                            {
                              id: album.id,
                              title: album.title,
                              description: album.description,
                              itemCount: album.itemCount,
                              colorIndex: globalIdx,
                            },
                            { left: r.left, top: r.top, width: r.width, height: r.height },
                          );
                        }}
                        className="relative block w-full aspect-[3/4] overflow-hidden rounded-r-xl rounded-l-[4px] border border-amber-200/25 shadow-[0_10px_22px_rgba(0,0,0,0.55)] group-hover:shadow-[0_18px_36px_rgba(0,0,0,0.75)] transition-shadow text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                        aria-label={`Open ${album.title} book`}
                      >
                        <YearBookAnimatedCover
                          year={titleSeed}
                          count={album.itemCount}
                          title={album.title}
                          colorIndex={globalIdx}
                          compact
                        />
                        <div className="absolute bottom-2.5 inset-x-0 flex justify-center pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="inline-flex items-center gap-1 rounded-full bg-black/65 backdrop-blur-sm px-2.5 py-0.5 text-[10px] text-amber-100">
                            <BookOpen className="h-2.5 w-2.5" />
                            Open Book
                          </span>
                        </div>
                      </button>

                      {/* Quick actions on hover */}
                      <div className="absolute top-2 right-2 z-20 flex items-center gap-1 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          title="Manage album photos"
                          aria-label={`Manage ${album.title} photos`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onManageAlbum(album.id);
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${album.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-rose-600"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteAlbum(album.id);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {album.isAutoSynced && (
                        <Badge
                          variant="secondary"
                          className="absolute bottom-2 left-2 z-20 text-[9px] px-1.5 py-0 bg-black/55 text-amber-100 border-0"
                        >
                          Folder
                        </Badge>
                      )}
                    </motion.div>
                  );
                })}
              </div>

              {/* 3D Wooden Shelf Plank */}
              <div className="relative z-0 -mt-1">
                {/* Top surface of shelf */}
                <div className="h-3 sm:h-4 mx-0 bg-gradient-to-b from-[#7b4f2e] to-[#613c21] dark:from-[#52321c] dark:to-[#3e2514] border-t border-amber-200/20" />
                {/* Front thickness lip */}
                <div className="h-3 sm:h-3.5 bg-gradient-to-b from-[#4d2f19] to-[#341f0f] dark:from-[#301c0e] dark:to-[#1f1209] shadow-[0_10px_24px_rgba(0,0,0,0.65)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
