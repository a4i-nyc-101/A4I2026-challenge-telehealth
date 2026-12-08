import json

with open('ui/data.json') as f:
    data_json = f.read().strip()

with open('ui/index.html') as f:
    html = f.read()

# Replace fetch('data.json') with inline JSON object
target = """    async function initApp() {
      try {
        const resp = await fetch('data.json');
        appData = await resp.json();
        
        setupCountyFilter();
        initMap();
        renderTable(appData.tracts);
        lucide.createIcons();
      } catch (err) {
        console.error("Failed to load dataset:", err);
      }
    }"""

replacement = f"""    const EMBEDDED_DATA = {data_json};

    function initApp() {{
      try {{
        appData = EMBEDDED_DATA;
        setupCountyFilter();
        initMap();
        renderTable(appData.tracts);
        lucide.createIcons();
      }} catch (err) {{
        console.error("Failed to initialize dataset:", err);
      }}
    }}"""

if target in html:
    html = html.replace(target, replacement)
    standalone_path = "/config/Desktop/AgentsForImpact/A4I2026-challenge-telehealth/ui/telehealth_equity_console.html"
    with open(standalone_path, 'w') as out:
        out.write(html)
    print("Standalone HTML generated at:", standalone_path)
else:
    print("Target string not found in index.html")
