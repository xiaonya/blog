# xiaonya 的博客与笔记

个人站点：[blog.xiaonya.com](https://blog.xiaonya.com)

用来记录 K8S 学习与 CKA 备考笔记，以及日常折腾的记录。基于 [Docusaurus 3](https://docusaurus.io/) 构建，部署在 GitHub Pages。

## 栏目

- **K8S**：入门基础概念、CKA 备考笔记（学习计划、备考总览、复习路线图与各周笔记）、命令速查
- **OceanBase**：学习笔记，整理中
- **软考 / 运维**：整理中
- **Timeline**：博客文章与日常记录
- **友链**：朋友们的博客

## 目录结构

```
.
├── blog/                  博客文章（Timeline）
├── docs/                  文档
│   ├── K8S/               K8S 笔记与 CKA 备考笔记
│   ├── OceanBase/         OceanBase 笔记（整理中）
│   ├── ruankao/           软考笔记（整理中）
│   └── operation/         运维笔记（整理中）
├── src/
│   ├── css/custom.css     全局样式
│   └── pages/             首页与友链页
├── static/img/            静态图片资源
├── docusaurus.config.js   站点配置（导航、页脚、插件）
├── sidebars.js            侧边栏配置
└── .github/workflows/     GitHub Actions 部署工作流
```

## 本地运行

需要 Node.js 20 及以上。

```bash
npm install
npm run start    # 启动开发服务器
npm run build    # 构建静态文件到 build/
npm run serve    # 本地预览构建结果
```

## 部署

推送到 `main` 分支后，GitHub Actions 会自动执行 `npm install && npm run build`，并把 `build/` 发布到 `gh-pages` 分支。线上地址：<https://blog.xiaonya.com>。
