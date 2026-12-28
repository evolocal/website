import "./load-env";

import { closeDatabase, getDatabase } from "../src/db";
import { matchBlogPosts, readAllBlogPosts } from "../src/modules/blog/store";
import { parseQuery } from "../src/modules/search/relevance";
import {
  countSearchFeedItems,
  listToolsPage,
  searchFeedItems,
  searchTools,
} from "../src/modules/search/search-queries";

const TERMS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["量化", "ollama", "RAG"];

function describe(rows: Array<{ name?: string; title?: string; titleZh?: string | null }>): string {
  const names = rows.map((row) => row.name ?? row.titleZh ?? row.title ?? "");
  return names.length > 0 ? names.slice(0, 4).join("、") : "无";
}

async function main() {
  const db = getDatabase();
  let failed = false;

  try {
    const posts = await readAllBlogPosts();
    for (const term of TERMS) {
      const query = parseQuery(term);
      if (!query) {
        console.error(`“${term}”：无法解析成检索条件`);
        failed = true;
        continue;
      }
      try {
        const blogs = matchBlogPosts(posts, term, 5);
        const [tools, items, total, page] = await Promise.all([
          searchTools(db, query, 5),
          searchFeedItems(db, query, 5, 0),
          countSearchFeedItems(db, query),
          listToolsPage(db, { q: term, sort: "recommended", page: 1 }, query, 5, 0),
        ]);
        console.log(`“${term}”（${query.tsquery}）`);
        console.log(`  全站搜索：工具 ${describe(tools)}；博客 ${describe(blogs)}；动态 ${describe(items)}（共 ${total} 条）`);
        console.log(`  目录内搜索：共 ${page.total} 个工具 ${describe(page.items)}`);
        if (tools.length + blogs.length + items.length === 0) {
          console.error("  ! 三类内容都没有命中，检查分词或数据");
          failed = true;
        }
      } catch (error) {
        console.error(`“${term}”：查询出错`, error);
        failed = true;
      }
    }
  } finally {
    await closeDatabase();
  }

  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
