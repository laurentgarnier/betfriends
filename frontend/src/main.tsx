import { render } from "preact";
import { App } from "./app";
import "./styles/theme.css";
import "./styles/access.css";
import "./styles/layout.css";
import "./styles/pronos.css";
import "./styles/ranking.css";
import "./styles/competition.css";
import "./styles/admin.css";
import "./styles/tools.css";

render(<App />, document.getElementById("app")!);
