
import React, { useState } from 'react';

const videos = [
  { title: 'Amazing World Around Us', creator: 'MIVO Discover', views: '12K views', time: '2 days ago', color: '#45318b', icon: '🌍' },
  { title: 'Technology of the Future', creator: 'Future Vision', views: '8.5K views', time: '1 day ago', color: '#176b75', icon: '🤖' },
  { title: 'Funny Moments', creator: 'Fun Studio', views: '25K views', time: '5 hours ago', color: '#a34e36', icon: '😂' },
  { title: 'Beautiful Nature', creator: 'Nature World', views: '6K views', time: '3 days ago', color: '#36734c', icon: '🌿' },
  { title: 'Space and Universe', creator: 'Space Zone', views: '18K views', time: '1 week ago', color: '#26365f', icon: '🚀' },
  { title: 'Creative Ideas', creator: 'Creator Hub', views: '4K views', time: 'Today', color: '#87436c', icon: '💡' }
];

export default function App() {
  const [active, setActive] = useState('Home');
  const [search, setSearch] = useState('');

  const filtered = videos.filter(video =>
    video.title.toLowerCase().includes(search.toLowerCase()) ||
    video.creator.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="brand-icon">▶</span> MIVO</div>
        <div className="search">
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search videos..."
          />
          <button>⌕</button>
        </div>
        <button className="upload">＋ Upload</button>
        <div className="avatar">M</div>
      </header>

      <div className="layout">
        <aside className="sidebar">
          {['Home', 'Shorts', 'Explore', 'Subscriptions', 'History', 'Playlists', 'Your Channel'].map(item => (
            <button
              key={item}
              className={active === item ? 'nav-item selected' : 'nav-item'}
              onClick={() => setActive(item)}
            >
              {item === 'Home' ? '⌂' : item === 'Shorts' ? '▣' : item === 'Explore' ? '✧' : item === 'Subscriptions' ? '◎' : item === 'History' ? '◷' : item === 'Playlists' ? '☷' : '♙'}
              <span>{item}</span>
            </button>
          ))}
          <div className="sidebar-note">Your video world starts here.</div>
        </aside>

        <main className="content">
          <section className="hero">
            <div>
              <div className="hero-label">WELCOME TO MIVO</div>
              <h1>Watch More.<br />Share More.</h1>
              <p>Discover videos, enjoy Shorts and connect with creators.</p>
              <button className="hero-button" onClick={() => setActive('Explore')}>Explore Videos →</button>
            </div>
            <div className="hero-art">▶</div>
          </section>

          <div className="categories">
            {['All', 'Music', 'Gaming', 'Technology', 'Comedy', 'Education', 'Sports'].map(category => (
              <button key={category} onClick={() => setActive(category)} className={active === category ? 'chip active-chip' : 'chip'}>
                {category}
              </button>
            ))}
          </div>

          <section className="section-heading">
            <h2>{active === 'Home' ? 'Recommended Videos' : active}</h2>
            <span>Discover something new</span>
          </section>

          <div className="video-grid">
            {filtered.map((video, index) => (
              <article className="video-card" key={video.title}>
                <div className="thumbnail" style={{ background: video.color }}>
                  <span className="thumbnail-icon">{video.icon}</span>
                  <span className="play">▶</span>
                  <span className="duration">{index % 2 === 0 ? '08:24' : '12:16'}</span>
                </div>
                <div className="video-info">
                  <div className="channel-avatar">{video.creator.charAt(0)}</div>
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

          {filtered.length === 0 && <p className="empty">No videos found. Try another search.</p>}
          <footer>MIVO © 2026 · Watch More. Share More.</footer>
        </main>
      </div>
    </div>
  );
}
