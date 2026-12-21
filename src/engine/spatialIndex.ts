export interface SpatialBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SpatialEntry<T = string> {
  id: T;
  bounds: SpatialBox;
}

function boxesOverlap(a: SpatialBox, b: SpatialBox): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

/**
 * O(log N) Spatial Quadtree for viewport culling and fast hit-testing
 * on giant animation scenes (up to 100,000+ drawings/strokes).
 */
export class SpatialQuadtree<T = string> {
  private readonly bounds: SpatialBox;
  private readonly capacity: number;
  private readonly maxDepth: number;
  private readonly depth: number;
  private items: SpatialEntry<T>[] = [];
  private children: SpatialQuadtree<T>[] | null = null;

  constructor(bounds: SpatialBox, capacity: number = 12, maxDepth: number = 8, depth: number = 0) {
    this.bounds = bounds;
    this.capacity = capacity;
    this.maxDepth = maxDepth;
    this.depth = depth;
  }

  public insert(entry: SpatialEntry<T>): boolean {
    if (!boxesOverlap(this.bounds, entry.bounds)) return false;

    if (this.children === null) {
      if (this.items.length < this.capacity || this.depth >= this.maxDepth) {
        this.items.push(entry);
        return true;
      }
      this.subdivide();
    }

    let placedInChild = false;
    if (this.children) {
      for (const child of this.children) {
        if (child.containsCompletely(entry.bounds)) {
          child.insert(entry);
          placedInChild = true;
          break;
        }
      }
    }
    if (!placedInChild) {
      this.items.push(entry);
    }
    return true;
  }

  public query(range: SpatialBox, out: SpatialEntry<T>[] = []): SpatialEntry<T>[] {
    if (!boxesOverlap(this.bounds, range)) return out;
    for (const item of this.items) {
      if (boxesOverlap(item.bounds, range)) {
        out.push(item);
      }
    }
    if (this.children) {
      for (const child of this.children) {
        child.query(range, out);
      }
    }
    return out;
  }

  public countNodes(): number {
    let total = 1;
    if (this.children) {
      for (const child of this.children) {
        total += child.countNodes();
      }
    }
    return total;
  }

  private containsCompletely(box: SpatialBox): boolean {
    return (
      box.minX >= this.bounds.minX &&
      box.maxX <= this.bounds.maxX &&
      box.minY >= this.bounds.minY &&
      box.maxY <= this.bounds.maxY
    );
  }

  private subdivide(): void {
    const midX = (this.bounds.minX + this.bounds.maxX) * 0.5;
    const midY = (this.bounds.minY + this.bounds.maxY) * 0.5;
    const nextDepth = this.depth + 1;
    this.children = [
      new SpatialQuadtree<T>({ minX: this.bounds.minX, minY: this.bounds.minY, maxX: midX, maxY: midY }, this.capacity, this.maxDepth, nextDepth),
      new SpatialQuadtree<T>({ minX: midX, minY: this.bounds.minY, maxX: this.bounds.maxX, maxY: midY }, this.capacity, this.maxDepth, nextDepth),
      new SpatialQuadtree<T>({ minX: this.bounds.minX, minY: midY, maxX: midX, maxY: this.bounds.maxY }, this.capacity, this.maxDepth, nextDepth),
      new SpatialQuadtree<T>({ minX: midX, minY: midY, maxX: this.bounds.maxX, maxY: this.bounds.maxY }, this.capacity, this.maxDepth, nextDepth),
    ];

    const keep: SpatialEntry<T>[] = [];
    for (const item of this.items) {
      let moved = false;
      for (const child of this.children) {
        if (child.containsCompletely(item.bounds)) {
          child.insert(item);
          moved = true;
          break;
        }
      }
      if (!moved) keep.push(item);
    }
    this.items = keep;
  }
}
