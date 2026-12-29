import Layout from '@theme/Layout';
import Heading from '@theme/Heading';
import useBaseUrl from '@docusaurus/useBaseUrl';
import styles from './links.module.css';

const FRIENDS = [
  {
    name: 'Dustella',
    url: 'https://www.dustella.net/',
    desc: 'Dustella 的自留地 · Dreaming to be a magician',
    domain: 'dustella.net',
    avatar: '/img/friends/dustella.jpg',
    initial: 'D',
    accent: '#7c5cff',
  },
  {
    name: 'Turbo',
    url: 'https://owow.cc/',
    desc: '/var/log/waka-kanou',
    domain: 'owow.cc',
    avatar: '/img/friends/turbo.jpg',
    initial: 'T',
    accent: '#0ea5a4',
  },
  {
    name: 'mumuzi',
    url: 'https://mumuzi.blog/',
    desc: '取证、CTF 与折腾笔记',
    domain: 'mumuzi.blog',
    avatar: '/img/friends/mumuzi.png',
    initial: 'M',
    accent: '#e07b39',
  },
  {
    name: 'zhufu',
    url: 'https://www.zhufucdev.com/',
    desc: 'Caturday 的个人站点，记录日常与长文',
    domain: 'zhufucdev.com',
    avatar: '/img/friends/zhufu.png',
    initial: 'Z',
    accent: '#e11d48',
  },
];

function FriendCard({name, url, desc, domain, avatar, initial, accent}) {
  return (
    <a
      className={styles.card}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      style={{'--accent': accent}}>
      <span className={styles.avatar} aria-hidden="true">
        <span className={styles.initial}>{initial}</span>
        <img
          src={useBaseUrl(avatar)}
          alt=""
          loading="lazy"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      </span>
      <span className={styles.info}>
        <span className={styles.name}>{name}</span>
        <span className={styles.desc}>{desc}</span>
        <span className={styles.domain}>{domain}</span>
      </span>
      <span className={styles.arrow} aria-hidden="true">↗</span>
    </a>
  );
}

export default function Links() {
  return (
    <Layout title="友链" description="友情链接">
      <main className={styles.page}>
        <div className="container">
          <header className={styles.header}>
            <Heading as="h1" className={styles.title}>友情链接</Heading>
            <p className={styles.subtitle}>朋友们的博客</p>
          </header>
          <div className={styles.grid}>
            {FRIENDS.map((f) => (
              <FriendCard key={f.url} {...f} />
            ))}
          </div>
        </div>
      </main>
    </Layout>
  );
}
