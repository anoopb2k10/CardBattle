const { createServer } = require("./src/server/createServer");

const port = Number(process.env.PORT || 3000);
const { server } = createServer();

server.listen(port, () => {
  console.log(`Sports card battle server listening on http://localhost:${port}`);
});
