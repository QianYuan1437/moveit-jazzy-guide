// anywidget ES module. One private port per output, including multiple views of a notebook.
export default {
  render({model, el}) {
    const path = '/files/panda-view.html#';
    const url = model.get('scene');
    if (!url?.startsWith(path)) throw Error('请重新运行视图的准备格');
    const frame = document.createElement('iframe');
    frame.title = 'Panda 运动学联动练习';
    frame.setAttribute('sandbox','allow-scripts');
    frame.style.cssText = 'display:block;width:100%;height:756px;border:0';
    let port, timer, pending, last = 0;
    const push = () => {
      clearTimeout(timer);
      if (!pending) return;
      last = performance.now();
      model.set('state', pending);
      pending = null;
      model.save_changes();
    };
    const send = (kind,data) => port?.postMessage({kind,data});
    const report = () => send('report',model.get('report'));
    const route = () => send('route',model.get('route'));
    const command = () => {
      const q = model.get('command');
      if (!port || !q?.length) return;
      send('command',q);
      // A command is a one-off input. Sending the same pose later must work.
      model.set('command',[]);
      model.save_changes();
    };
    const curve = () => send('curve',model.get('curve'));
    const mirror = () => {
      const s = model.get('state');
      if (s?.id && !s.id.startsWith(key + ':')) send('mirror',s);
    };
    const key = crypto.randomUUID();
    frame.onload = () => {
      port?.close();
      const channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = ({data}) => {
        if (data.kind === 'query' && model.get('query') !== undefined) {
          model.set('query',data.data);
          model.save_changes();
        }
        if (data.kind === 'state') {
          pending = data.data;
          clearTimeout(timer);
          // Always flush the last event, even after a rapid drag.
          timer = setTimeout(push, Math.max(0, 95 - (performance.now()-last)));
        }
      };
      frame.contentWindow.postMessage({kind:'panda-connect',key},'*',[channel.port2]);
      curve();
      mirror();
      command();
      report();
    };
    const events = {report,command,curve,route,state:mirror};
    Object.entries(events).forEach(([name,fn])=>model.on('change:'+name,fn));
    frame.src = url;
    el.replaceChildren(frame);
    return () => {
      clearTimeout(timer);
      frame.onload = null;
      port?.close();
      Object.entries(events).forEach(([name,fn])=>model.off('change:'+name,fn));
      frame.remove();
    };
  }
};
