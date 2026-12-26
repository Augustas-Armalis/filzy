import { useReveal } from "@/pages/movie/motion";

export function Reveal({ as: Tag = "div", children, ...props }) {
  const ref = useReveal();
  return <Tag ref={ref} {...props}>{children}</Tag>;
}
