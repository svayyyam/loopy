const motion = matchMedia('(prefers-reduced-motion: reduce)');
class AgentStage extends HTMLElement {
  connectedCallback() {
    const observer = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.update();
    });
    observer.observe(this);
    motion.addEventListener('change', this.update);
    this.stop = () => {
      observer.disconnect();
      motion.removeEventListener('change', this.update);
      this.scene?.dispose();
      this.scene = null;
    };
  }

  disconnectedCallback() { this.stop(); }

  update = async () => {
    if (this.visible && !motion.matches && !this.scene && !this.loading) {
      this.loading = true;
      try {
        const img = this.querySelector('img');
        const [{mount}] = await Promise.all([import('./sculpture.js'), img.decode()]);
        if (this.isConnected && !motion.matches) this.scene = mount(this.querySelector('button'), img);
      } catch (error) {
        console.warn('Using static agent portrait', error);
      } finally {
        this.loading = false;
      }
    }
    this.scene?.play(this.visible && !motion.matches);
  };
}
customElements.define('agent-stage', AgentStage);
