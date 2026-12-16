const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function checkRenderer({ Markdown }) {
  const html = renderToStaticMarkup(
    createElement(Markdown, {
      content: "[Guide](/guide) and ~~old~~",
      components: {
        a: ({ children }) => createElement("strong", null, children),
      },
    }),
  );
  assert.match(html, /<strong>Guide<\/strong>/);
  assert.match(html, /<del>old<\/del>/);
}

checkRenderer(require("@useago/sdk/react"));
import("@useago/sdk/react").then(checkRenderer);
