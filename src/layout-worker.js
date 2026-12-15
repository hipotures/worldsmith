// One job per worker. The layout's only function is rebuilt from face channel 0 by the baker.
self.onmessage = ({ data }) => {
  const layout = window.WS.gen.terrain.buildLayout(data);
  layout.crustAt = !!layout.crustAt;
  const buffers = [layout.listData, ...layout.faces.flat()].map((a) => a.buffer);
  self.postMessage(layout, buffers);
};
