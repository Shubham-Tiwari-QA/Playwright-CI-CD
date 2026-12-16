const http = require("http");
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "reports", "mysql-viewer.html");
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(fs.readFileSync(file));
});
server.listen(8765, "127.0.0.1", () => console.log("READY http://127.0.0.1:8765"));
