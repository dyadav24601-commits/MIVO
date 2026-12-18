
import React, { useState } from 'react';

type Video = {
  title: string;
  creator: string;
  views: string;
  time: string;
  color: string;
  icon: string;
  duration: string;
  type: 'long' | 'short' | 'live';
  category: string;
};

const videos: Video[] = [
  { title: 'Amazing World Around Us', creator: 'MIVO Discover', views: '12K views', time: '2 days ago', color: '#45318b', icon: '🌍', duration: '08:24', type: 'long', category: 'Education' },
  { title: 'Technology of the Future', creator: 'Future Vision', views: '8.5K views', time: '1 day ago', color: '#176b75', icon: '🤖', duration: '12:16', type: 'long', category: 'Technology' },
  { title: 'Funny Moments', creator: 'Fun Studio', views: '25K views', time: '5 hours ago', color: '#a34e36', icon: '😂', duration: '00:45', type: 'short', category: 'Comedy' },
  { title: 'Beautiful Nature', creator: 'Nature World', views: '6K views', time: '3 days ago', color: '#36734c', icon: '🌿', duration: '15:32', type: 'long', category: 'Education' },
  { title: 'Space and Universe', creator: 'Space Zone', views: '18K views', time: '1 week ago', color: '#26365f', icon: '🚀', duration: '42:10', type: 'long', category: 'Education' },
  { title: 'Creative Ideas', creator: 'Creator Hub', views: '4K views', time: 'Today', color: '#87436c', icon: '💡', duration: '00:30', type: 'short', category: 'Technology' },
  { title: 'Amazing Gaming Moments', creator: 'Game World', views: '15K views', time: 'Today', color: '#254c85', icon: '🎮', duration: '00:55', type: 'short', category: 'Gaming' },
  { title: 'The Future of Science', creator: 'Science Hub', views: '20K views', time: 'Yesterday', color: '#176b75', icon: '🔬', duration: '1:20:00', type: 'long', category: 'Education' },
  { title: 'Music and Relaxation', creator: 'Music Studio', views: '9K views', time: 'Today', color: '#87436c', icon: '🎵', duration: '00:40', type: 'short', category: 'Music' },
  { title: 'MIVO Creator Live', creator: 'MIVO Live', views: 'Live now', time: 'Now', color: '#9a293f', icon: '🔴', duration: 'LIVE', type: 'live', category: 'Entertainment' }
];

const navigation = [
  'Home',
  'Long Videos',
  'Shorts',
  'Live',
  'Explore',
  'Subscriptions',
  'History',
  'Playlists',
  'Your Channel'
];

export default function App() {
  const [active, setActive] = useState('Home');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  const filtered = videos.filter(video => {
    const matchesSearch =
      video.title.toLowerCase().includes(search.toLowerCase()) ||
      video.creator.toLowerCase().includes(search.toLowerCase());

    const matchesType =
      active === 'Long Videos' ? video.type === 'long' :
      active === 'Shorts' ? video.type === 'short' :
      active === 'Live' ? video.type === 'live' : true;

    const matchesCategory =
      category === 'All' || video.category === category;

    return matchesSearch && matchesType && matchesCategory;
  });

  const getIcon = (item: string) => {
    const icons: Record<string, string> = {
      Home: '⌂',
      'Long Videos': '▶',
      Shorts: '▣',
      Live: '🔴',
      Explore: '✧',
      Subscriptions: '◎',
      History: '◷',
      Playlists: '☷',
      'Your Channel': '♙'
    };
    return icons[item] || '•';
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">▶</span> MIVO
        </div>

        <div className="search">
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search videos..."
          />
          <button>⌕</button>
        </div>

        <button className="upload" onClick={() => setActive('Upload')}>
          ＋ Upload
        </button>

        <div className="avatar">M</div>
      </header>

      <div className="layout">
        <aside className="sidebar">
          {navigation.map(item => (
            <button
              key={item}
              className={active === item ? 'nav-item selected' : 'nav-item'}
              onClick={() => {
                setActive(item);
                setCategory('All');
              }}
            >
              {getIcon(item)}
              <span>{item}</span>
            </button>
          ))}

          <div className="sidebar-note">
            Your video world starts here.
          </div>
        </aside>

        <main className="content">
          {active === 'Home' && (
            <section className="hero">
              <div>
                <div className="hero-label">WELCOME TO MIVO</div>
                <h1>Watch More.<br />Share More.</h1>
                <p>
                  Discover videos, enjoy Shorts and connect with creators.
                </p>
                <button
                  className="hero-button"
                  onClick={() => setActive('Explore')}
                >
                  Explore Videos →
                </button>
              </div>
              <div className="hero-art">▶</div>
            </section>
          )}

          <div className="categories">
            {['All', 'Music', 'Gaming', 'Technology', 'Comedy', 'Education', 'Sports'].map(item => (
              <button
                key={item}
                onClick={() => setCategory(item)}
                className={category === item ? 'chip active-chip' : 'chip'}
              >
                {item}
              </button>
            ))}
          </div>

          <section className="section-heading">
            <h2>
              {active === 'Home' ? 'Recommended Videos' :
               active === 'Explore' ? 'Explore Videos' :
               active === 'Upload' ? 'Upload Videos' : active}
            </h2>
            <span>Discover something new</span>
          </section>

          {active === 'Upload' ? (
            <div className="upload">
              Upload feature coming soon.
            </div>
          ) : (
            <div className="video-grid">
              {filtered.map((video, index) => (
                <article className="video-card" key={video.title}>
                  <div
                    className="thumbnail"
                    style={{ background: video.color }}
                  >
                    <span className="thumbnail-icon">{video.icon}</span>
                    <span className="play">▶</span>
                    <span className="duration">
                      {video.duration}
                    </span>
                  </div>

                  <div className="video-info">
                    <div className="channel-avatar">
                      {video.creator.charAt(0)}
                    </div>

                    <div>
                      <h3>{video.title}</h3>
                      <p>{video.creator}</p>
                      <p>{video.views} · {video.time}</p>
                    </div>

                    <button className="more">⋮</button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {filtered.length === 0 && active !== 'Upload' && (
            <p className="empty">
              No videos found. Try another search.
            </p>
          )}

          <footer>
            MIVO © 2026 · Watch More. Share More.
          </footer>
        </main>
      </div>
    </div>
  );
}
