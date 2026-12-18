import { mount } from "../../shared/shell";
import type { ViewProps } from "../../shared/contracts";
import * as domain from "./domain";
import "./base.css";
import App from "./App";
import "./style.css";

export type Props = ViewProps<domain.State, Parameters<typeof domain.apply>[1]>;
mount("Wayline", "wayline-dispatch", "routes", domain, App);
