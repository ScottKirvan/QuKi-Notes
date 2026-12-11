/**
 * The folded corner at the editor's top right (BEHAVIOR_SPEC.md §4 "Dog-ear
 * and flipping"): tapping it dog-ears the open QuKi, tapping it again unfolds
 * it. It is disabled for a QuKi that has not been saved yet, as it has no
 * sidecar to carry the mark.
 */
export interface DogEarCorner {
  element: HTMLButtonElement;
  show: (state: { dogEared: boolean; enabled: boolean }) => void;
}

export function createDogEarCorner(host: HTMLElement, onToggle: () => void): DogEarCorner {
  const button = document.createElement("button");
  button.type = "button";
  button.id = "dog-ear-corner";
  button.disabled = true;
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-label", "Dog-ear");
  button.title = "Dog-ear";
  // Keep the editor's focus (and Android's keyboard) where it is: a tap here is not a tap on the text.
  button.addEventListener("pointerdown", (event) => event.preventDefault());
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", onToggle);
  host.append(button);

  return {
    element: button,
    show: ({ dogEared, enabled }) => {
      button.disabled = !enabled;
      button.setAttribute("aria-pressed", String(dogEared));
      const label = dogEared ? "Unfold" : "Dog-ear";
      button.setAttribute("aria-label", label);
      button.title = label;
    },
  };
}
