/* eslint-disable @typescript-eslint/no-unused-vars */
/// <reference types="vite/client" />

declare module '*?img' {
  const value: Promise<HTMLImageElement>;
  export default value;
}

declare module '*?anim' {
  const value: Promise<HTMLImageElement[]>;
  export default value;
}

declare module '*.csv' {
  const value: unknown;
  export default value;
}

declare module '*.glsl' {
  const value: string;
  export default value;
}

declare module '*?scene' {
  const value: import('@canvas-commons/core').FullSceneDescription;
  export default value;
}

declare type Callback = (...args: any[]) => void;
