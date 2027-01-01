import clsx from 'clsx';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Layout from '@theme/Layout';
import Heading from '@theme/Heading';
import styles from './index.module.css';

const SECTIONS = [
  {
    name: 'K8S',
    to: '/docs/K8S/',
    desc: '集群搭建、入门概念、CKA 备考笔记与命令速查',
    status: '持续更新',
    active: true,
    tags: ['入门基础概念', 'CKA 备考笔记', '命令速查'],
  },
  {
    name: 'OceanBase',
    to: '/docs/OceanBase/intro',
    desc: 'OceanBase 学习笔记',
    status: '整理中',
  },
  {
    name: '软考',
    to: '/docs/ruankao/intro',
    desc: '软考相关笔记',
    status: '整理中',
  },
  {
    name: '运维',
    to: '/docs/operation/intro',
    desc: '运维与排障记录',
    status: '整理中',
  },
];

const QUICK_LINKS = [
  {
    name: 'Timeline',
    to: '/blog',
    desc: '博客与日常记录',
  },
  {
    name: '友链',
    to: '/links',
    desc: '朋友们的博客',
  },
  {
    name: 'GitHub',
    href: 'https://github.com/xiaonya/blog',
    desc: '本站源码',
  },
];

function SectionCard({section}) {
  return (
    <Link
      to={section.to}
      className={clsx(styles.card, section.active && styles.cardActive)}>
      <div className={styles.cardHead}>
        <span className={styles.cardName}>{section.name}</span>
        <span
          className={clsx(
            styles.badge,
            section.active ? styles.badgeActive : styles.badgeMuted,
          )}>
          {section.status}
        </span>
      </div>
      <p className={styles.cardDesc}>{section.desc}</p>
      {section.tags && (
        <div className={styles.tags}>
          {section.tags.map((tag) => (
            <span key={tag} className={styles.tag}>
              {tag}
            </span>
          ))}
        </div>
      )}
    </Link>
  );
}

function QuickLink({item}) {
  const content = (
    <>
      <span className={styles.quickName}>{item.name}</span>
      <span className={styles.quickDesc}>{item.desc}</span>
      <span className={styles.quickArrow} aria-hidden="true">
        ↗
      </span>
    </>
  );
  if (item.href) {
    return (
      <a
        className={styles.quickLink}
        href={item.href}
        target="_blank"
        rel="noopener noreferrer">
        {content}
      </a>
    );
  }
  return (
    <Link className={styles.quickLink} to={item.to}>
      {content}
    </Link>
  );
}

function HomepageHeader() {
  const {siteConfig} = useDocusaurusContext();
  return (
    <header className={clsx('hero hero--primary', styles.heroBanner)}>
      <div className="container">
        <Heading as="h1" className="hero__title">
          {siteConfig.title}
        </Heading>
        <p className="hero__subtitle">{siteConfig.tagline}</p>
        <p className={styles.heroDesc}>
          个人学习笔记与日常记录，目前主要更新 K8S 与 CKA 备考内容。
        </p>
        <div className={styles.buttons}>
          <Link
            className={clsx(styles.button, styles.buttonSolid)}
            to="/docs/K8S/">
            K8S 笔记
          </Link>
          <Link
            className={clsx(styles.button, styles.buttonGhost)}
            to="/blog">
            Timeline
          </Link>
        </div>
      </div>
    </header>
  );
}

export default function Home() {
  return (
    <Layout description="xiaonya 的个人站点：K8S 学习笔记、CKA 备考记录与日常博客。">
      <HomepageHeader />
      <main className={styles.main}>
        <section className={styles.section}>
          <div className="container">
            <Heading as="h2" className={styles.sectionTitle}>
              笔记栏目
            </Heading>
            <div className={styles.sectionGrid}>
              {SECTIONS.map((section) => (
                <SectionCard key={section.name} section={section} />
              ))}
            </div>
          </div>
        </section>
        <section className={styles.section}>
          <div className="container">
            <Heading as="h2" className={styles.sectionTitle}>
              更多
            </Heading>
            <div className={styles.quickGrid}>
              {QUICK_LINKS.map((item) => (
                <QuickLink key={item.name} item={item} />
              ))}
            </div>
          </div>
        </section>
      </main>
    </Layout>
  );
}
