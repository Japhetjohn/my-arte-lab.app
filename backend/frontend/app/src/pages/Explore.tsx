import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Search, Grid3X3, List, X, Clock } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { CreatorCard } from '@/components/shared/CreatorCard';
import { CategoryCard } from '@/components/shared/CategoryCard';
import { EmptyState } from '@/components/shared/EmptyState';
import { getCreatorProfileUrl } from '@/lib/utils';
import { isSameAccount } from '@/lib/ownership';
import { api } from '@/contexts/AuthContext';
import { useAuth } from '@/contexts/AuthContext';
import type { Creator, Category } from '@/types';
import { toast } from '@/components/ui/sonner';

const defaultCategories: Category[] = [
  { id: 'photography', name: 'Photography', icon: '/images/category-photography.png', description: 'Professional photos', creatorCount: 0 },
  { id: 'videography', name: 'Videography & Video Editing', icon: '/images/category-video.png', description: 'Video editing & animation', creatorCount: 0 },
  { id: 'graphic_design', name: 'Graphic Design', icon: '/images/category-design.png', description: 'Graphic design', creatorCount: 0 },
  { id: 'ui_ux_design', name: 'UI/UX Design', icon: '/images/category-design.png', description: 'UI/UX design', creatorCount: 0 },
  { id: 'content_creation', name: 'Content Creation', icon: '/images/category-writing.png', description: 'Content creation', creatorCount: 0 },
  { id: 'ugc_creators', name: 'UGC Creators', icon: '/images/category-marketing.png', description: 'UGC creators', creatorCount: 0 },
  { id: 'creative_direction', name: 'Creative Direction', icon: '/images/category-writing.png', description: 'Creative direction', creatorCount: 0 },
  { id: 'motion_graphics', name: 'Motion Graphics & Animation', icon: '/images/category-video.png', description: 'Motion graphics', creatorCount: 0 },
  { id: 'crafts_handmade', name: 'Crafts & Handmade Arts', icon: '/images/category-photography.png', description: 'Handmade arts', creatorCount: 0 },
];

const SEARCH_HISTORY_KEY = 'myartelab_search_history';
const MAX_HISTORY = 8;

function getSearchHistory(): string[] {
  try {
    const stored = localStorage.getItem(SEARCH_HISTORY_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch { return []; }
}

function addToSearchHistory(query: string) {
  if (!query.trim()) return;
  try {
    const history = getSearchHistory();
    const trimmed = query.trim();
    const filtered = history.filter(h => h.toLowerCase() !== trimmed.toLowerCase());
    const updated = [trimmed, ...filtered].slice(0, MAX_HISTORY);
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(updated));
  } catch { /* ignore */ }
}

function removeFromSearchHistory(query: string) {
  try {
    const history = getSearchHistory();
    const updated = history.filter(h => h !== query);
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(updated));
  } catch { /* ignore */ }
}

export function Explore() {
  const { user: currentUser } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [categories] = useState<Category[]>(defaultCategories);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  // Load history on mount
  useEffect(() => {
    setSearchHistory(getSearchHistory());
  }, []);

  // Close history on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowHistory(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Read URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cat = params.get('category');
    const q = params.get('q');
    if (cat) setSelectedCategory(cat);
    if (q) setSearchQuery(q);
  }, []);

  const fetchCreators = useCallback(async (opts: { q?: string; category?: string | null; tab?: string } = {}) => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams();
      params.set('limit', '100');
      if (opts.q?.trim()) params.set('q', opts.q.trim());
      if (opts.category && opts.category !== 'all') params.set('category', opts.category);
      if (opts.tab === 'top-rated') params.set('minRating', '4.5');

      const res = await api.get(`/creators?${params.toString()}`);
      let all = res.data.data?.results || res.data.data || [];

      if (currentUser) {
        all = all.filter((c: any) => !isSameAccount(currentUser, c));
      }
      if (opts.tab === 'verified') all = all.filter((c: Creator) => c.isVerified);
      if (opts.tab === 'available') all = all.filter((c: Creator) => c.availability === 'available' || !c.availability);

      setCreators(all);
    } catch {
      toast.error("We couldn't load creators right now.");
    } finally {
      setIsLoading(false);
    }
  }, [currentUser]);

  // Initial load
  useEffect(() => { fetchCreators(); }, []);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCreators({ q: searchQuery, category: selectedCategory, tab: activeTab });
    }, 500);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedCategory, activeTab]);

  const doSearch = (query: string) => {
    setSearchQuery(query);
    setShowHistory(false);
    if (query.trim()) {
      addToSearchHistory(query.trim());
      setSearchHistory(getSearchHistory());
    }
    fetchCreators({ q: query, category: selectedCategory, tab: activeTab });
    const url = new URL(window.location.href);
    if (query.trim()) url.searchParams.set('q', query.trim());
    else url.searchParams.delete('q');
    window.history.pushState({}, '', url);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doSearch(searchQuery);
  };

  const handleCategoryClick = (category: Category) => {
    setSelectedCategory(category.id);
    setSearchQuery('');
    setShowHistory(false);
    const url = new URL(window.location.href);
    url.searchParams.set('category', category.id);
    url.searchParams.delete('q');
    window.history.pushState({}, '', url);
    fetchCreators({ category: category.id, tab: activeTab });
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory(null);
    setActiveTab('all');
    setShowHistory(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('category');
    url.searchParams.delete('q');
    window.history.pushState({}, '', url);
    fetchCreators();
  };

  const getSelectedCategoryName = () => categories.find(c => c.id === selectedCategory)?.name || selectedCategory;

  const displayedCreators = useMemo(() => {
    return creators.filter((c) => !isSameAccount(currentUser, c));
  }, [creators, currentUser]);

  if (isLoading && displayedCreators.length === 0) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spinner size="lg" variant="primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20 lg:pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900">Explore creators</h1>
        <div className="flex items-center gap-2">
          <Button variant={viewMode === 'grid' ? 'default' : 'outline'} size="icon" onClick={() => setViewMode('grid')}
            className={`h-11 w-11 sm:h-9 sm:w-9 ${viewMode === 'grid' ? 'bg-[#9747FF]' : ''}`}>
            <Grid3X3 className="w-5 h-5 sm:w-4 sm:h-4" />
          </Button>
          <Button variant={viewMode === 'list' ? 'default' : 'outline'} size="icon" onClick={() => setViewMode('list')}
            className={`h-11 w-11 sm:h-9 sm:w-9 ${viewMode === 'list' ? 'bg-[#9747FF]' : ''}`}>
            <List className="w-5 h-5 sm:w-4 sm:h-4" />
          </Button>
        </div>
      </div>

      {/* Search with history */}
      <div ref={searchRef} className="relative">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-0 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            <Input
              type="text"
              variant="line"
              placeholder="Search creators, skills, category, city..."
              className="pl-7 pr-8 h-[56px] text-[16px]"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setShowHistory(true)}
            />
            {isLoading && <Spinner size="sm" variant="muted" className="absolute right-3 top-1/2 -translate-y-1/2" />}
            {!isLoading && searchQuery && (
              <button type="button" onClick={() => { setSearchQuery(''); setShowHistory(true); }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {(searchQuery || selectedCategory || activeTab !== 'all') && (
            <Button type="button" variant="ghost" onClick={clearFilters} className="gap-2">
              <X className="w-4 h-4" /> Clear
            </Button>
          )}
        </form>

        {/* Search History Dropdown */}
        {showHistory && !searchQuery && searchHistory.length > 0 && (
          <div className="absolute z-50 w-full mt-1 bg-white rounded-lg shadow-lg border border-gray-200 overflow-hidden">
            <div className="p-3">
              <div className="flex items-center gap-2 text-xs text-gray-500 mb-2">
                <Clock className="w-3 h-3" />
                <span>Recent searches</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((query, idx) => (
                  <button key={idx} onClick={() => doSearch(query)}
                    className="min-h-[44px] group flex items-center gap-1 px-3 bg-gray-100 hover:bg-[#9747FF]/10 rounded-[10px] text-[15px] text-gray-700 hover:text-[#9747FF] transition-colors">
                    <Clock className="w-3 h-3 text-gray-400" />
                    <span>{query}</span>
                    <span onClick={(e) => { e.stopPropagation(); removeFromSearchHistory(query); setSearchHistory(getSearchHistory()); }}
                      className="ml-1 text-gray-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                      <X className="w-3 h-3" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Categories */}
      {!selectedCategory && !searchQuery && (
        <div>
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Browse categories</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {categories.map((cat) => (
              <CategoryCard key={cat.id} category={cat} onClick={handleCategoryClick} />
            ))}
          </div>
        </div>
      )}

      {/* Selected Category Badge */}
      {selectedCategory && (
        <div className="flex items-center gap-2 bg-[#9747FF]/10 px-4 py-3 rounded-lg">
          <span className="text-sm text-gray-600">Showing:</span>
          <span className="px-3 py-1 bg-[#9747FF] text-white text-sm rounded-full font-medium capitalize">
            {getSelectedCategoryName()}
          </span>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={clearFilters}>Remove filter</Button>
        </div>
      )}

      {/* Creators */}
      <Tabs value={activeTab} onValueChange={(tab) => { setActiveTab(tab); fetchCreators({ q: searchQuery, category: selectedCategory, tab }); }} className="w-full">
        <TabsList className="flex w-full overflow-x-auto scrollbar-hide lg:w-auto lg:inline-flex">
          <TabsTrigger value="all" className="flex-shrink-0">All</TabsTrigger>
          <TabsTrigger value="verified" className="flex-shrink-0">Verified</TabsTrigger>
          <TabsTrigger value="available" className="flex-shrink-0">Available</TabsTrigger>
          <TabsTrigger value="top-rated" className="flex-shrink-0">Top rated</TabsTrigger>
        </TabsList>

        <TabsContent value={activeTab} className="mt-6">
          {displayedCreators.length > 0 ? (
            <div className={`grid ${viewMode === 'grid' ? 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4' : 'grid-cols-1 gap-4'}`}>
              {displayedCreators.map((creator) => (
                <CreatorCard key={creator.id} creator={creator} onViewProfile={(c) => window.location.href = getCreatorProfileUrl(c)} onBook={(c) => window.location.href = `/bookings?creator=${c.id || (c as any)._id}`} />
              ))}
            </div>
          ) : (
            <EmptyState
              image="/images/empty-search.png"
              title="No creators found"
              description={searchQuery ? "No matches this time. Try another search and see who's out there." : selectedCategory ? `No creators found in ${getSelectedCategoryName()} right now.` : "No creators found right now."}
              actionLabel={searchQuery || selectedCategory ? 'Clear filters' : undefined}
              onAction={searchQuery || selectedCategory ? clearFilters : undefined}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
