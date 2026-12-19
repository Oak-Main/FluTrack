import unittest

from scripts.compile_md_mirrors import extract_article_markdown


class MarkdownSourceLinksTest(unittest.TestCase):
    def test_source_urls_survive_paragraphs_and_lists(self):
        recent = "https://smchealth.org/respiratory-virus-update-dec-18-2026/"
        previous = "https://smchealth.org/respiratory-virus-update-dec-11-2026/"
        cdc = "https://www.cdc.gov/respiratory-viruses/data/"
        html = f"""<main><article id="weekly-report">
          <h1>Weekly report</h1>
          <p>County reports <a href="{recent}">current</a> and <a href="{previous}">prior</a>.
            <a href="{recent}">Read the current report again</a>.</p>
          <ul><li>Source comparison <a href="{cdc}">CDC</a> and <a href="{previous}">county</a>.</li></ul>
          <p>Source printed as <a href="{cdc}">{cdc}</a>.</p>
          <p>Related <a href="/season/">archive</a> and <a href="javascript:void(0)">control</a>.</p>
        </article></main>"""

        markdown, _ = extract_article_markdown(html, "https://flufollower.com/", "/", "FluTrack")

        self.assertIn(f"({recent}, {previous})", markdown)
        self.assertEqual(markdown.count(recent), 1)
        self.assertIn(f"({cdc}, {previous})", markdown)
        self.assertEqual(markdown.count(cdc), 2)
        self.assertNotIn("javascript:", markdown)


if __name__ == "__main__":
    unittest.main()
