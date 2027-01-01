// @ts-check
// `@type` JSDoc annotations allow editor autocompletion and type checking
// (when paired with `@ts-check`).
// There are various equivalent ways to declare your Docusaurus config.
// See: https://docusaurus.io/docs/api/docusaurus-config

import {themes as prismThemes} from 'prism-react-renderer';

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

/** @type {import('@docusaurus/types').Config} */
const config = {
  title: 'xiaonya',
  tagline: 'Time2Record',
  favicon: 'img/favicon.ico',

  // Future flags, see https://docusaurus.io/docs/api/docusaurus-config#future
  future: {
    v4: true, // Improve compatibility with the upcoming Docusaurus v4
  },

  // Set the production url of your site here
  url: 'http://xiaonya.github.io',
  // Set the /<baseUrl>/ pathname under which your site is served
  // For GitHub pages deployment, it is often '/<projectName>/'
  baseUrl: '/',

  // GitHub pages deployment config.
  // If you aren't using GitHub pages, you don't need these.
  organizationName: 'xiaonya', // Usually your GitHub org/user name.
  projectName: 'blog', // Usually your repo name.

  onBrokenLinks: 'throw',

  // Even if you don't use internationalization, you can use this field to set
  // useful metadata like html lang. For example, if your site is Chinese, you
  // may want to replace "en" with "zh-Hans".
  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      /** @type {import('@docusaurus/preset-classic').Options} */
      ({
        docs: {
          sidebarPath: './sidebars.js',
          // Remove this to remove the "edit this page" links.
          editUrl: 'https://github.com/xiaonya/blog/tree/main/',
        },
        blog: {
          showReadingTime: true,
          feedOptions: {
            type: ['rss', 'atom'],
            xslt: true,
          },
          // Remove this to remove the "edit this page" links.
          editUrl: 'https://github.com/xiaonya/blog/tree/main/',
          // Useful options to enforce blogging best practices
          onInlineTags: 'warn',
          onInlineAuthors: 'warn',
          onUntruncatedBlogPosts: 'warn',
        },
        theme: {
          customCss: './src/css/custom.css',
        },
      }),
    ],
  ],

  themeConfig:
    /** @type {import('@docusaurus/preset-classic').ThemeConfig} */
    ({
      // Replace with your project's social card
      image: 'img/docusaurus-social-card.jpg',
      colorMode: {
        respectPrefersColorScheme: true,
      },
      navbar: {
        title: 'xiaonya',
        logo: {
          alt: 'Cat',
          src: 'img/logo.jpg',
        },
        items: [
          {
            type: 'docSidebar',
            sidebarId: 'K8SSidebar',
            position: 'left',
            label: 'K8S',
          },
          {
            type: 'docSidebar',
            sidebarId: 'OceanBaseSidebar',
            position: 'left',
            label: 'OceanBase',
          },
          {
            type: 'docSidebar',
            sidebarId: 'ruankaoSidebar',
            position: 'left',
            label: '软考',
          },
          {
            type: 'docSidebar',
            sidebarId: 'OPSSidebar',
            position: 'left',
            label: '运维',
          },
          {to: '/links', label: '友链', position: 'right'},
          {to: '/blog', label: 'Timeline', position: 'right'},
          {
            href: 'https://github.com/xiaonya/blog',
            label: 'GitHub',
            position: 'right',
          },
        ],
      },
      footer: {
        style: 'dark',
        links: [
          {
            title: '笔记',
            items: [
              {
                label: 'K8S',
                to: '/docs/K8S/',
              },
              {
                label: 'OceanBase',
                to: '/docs/OceanBase/intro',
              },
              {
                label: '软考',
                to: '/docs/ruankao/intro',
              },
              {
                label: '运维',
                to: '/docs/operation/intro',
              },
            ],
          },
          {
            title: 'Social Links',
            items: [
              {
                label: 'GitHub',
                href: 'https://github.com/xiaonya/blog',
              },
              {
                label: 'Mail',
                href: 'mailto:xiao_nya@qq.com',
              },
              {
                label: 'Telegram',
                href: 'https://t.me/Forensics_Cat',
              },
            ],
          },
          {
            title: 'More',
            items: [
              {
                label: 'Timeline',
                to: '/blog',
              },
              {
                label: '友链',
                to: '/links',
              },
            ],
          },
        ],
        copyright: `Copyright © ${new Date().getFullYear()} xiaonya. Built with Docusaurus.`,
      },
      prism: {
        theme: prismThemes.github,
        darkTheme: prismThemes.dracula,
        additionalLanguages: ['powershell', 'php', 'ini', 'bash', 'json', 'docker'],
      },
    }),
};

export default config;
