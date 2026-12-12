"use client";

// 盒子的“整理”状态，首页整理盒子（boxes-home.tsx）和盒子里整理藏品（box-page.tsx）共用：
// 整理时先改本地的顺序，每改一步就排着队交给服务器存；能拖着排；
// 服务器上的数据回来了（一次操作做完了），就拿它校准本地记的顺序。
import { useEffect, useRef, useState, useTransition, type RefObject } from "react";
import { useRouter } from "next/navigation";
import {
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { toast } from "sonner";

export type Sensors = ReturnType<typeof useSensors>;

/** 整理时的一套状态和操作。 */
interface Arranging<T> {
  // 现在显示的那几项：没在整理、或者本地没有改动时就是服务器给的，否则按本地的顺序
  shown: T[];
  // 各项的编号，按显示的先后：整理中是本地的顺序，否则是服务器给的
  order: string[];
  // 正在整理
  arranging: boolean;
  // 正在拖着的那一项的编号
  activeId: string | null;
  // 拖着的那一项浮起来时有多宽：和它原来的格子一样宽
  overlayWidth: number | undefined;
  // 还有改动没存完。这时“完成整理”先不能点，也不拿服务器的数据校准本地
  saving: boolean;
  sensors: Sensors;
  // 最新的那几项。拖动结束时要用它：事件处理函数拿到的是渲染那一刻的
  latest: RefObject<T[]>;
  startArranging: () => void;
  stopArranging: () => void;
  setOrder: (update: (previous: string[]) => string[]) => void;
  // 本地的顺序放掉，回到服务器上的
  resetOrder: () => void;
  handleDragStart: (event: DragStartEvent) => void;
  finishDrag: () => void;
  // 记一笔“还没做完的操作”，在 transition 里排队调用服务器
  dispatch: (work: () => Promise<unknown>) => void;
  // 排队调用服务器并等待它完成（比如弹窗里的删除），同样记入 saving 状态，保证不会让 pending 计数失衡
  runAction: (work: () => Promise<unknown>) => Promise<void>;
}

/**
 * server 是服务器给的那几项。
 * onSynced 在拿服务器的数据校准本地时调用：调用方自己记着的、同样“服务器回来就该放掉”的东西（比如刚改过的名字）放在这里放。
 */
export function useArranging<T extends { id: string }>(
  server: T[],
  onSynced?: () => void,
): Arranging<T> {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [arranging, setArranging] = useState(false);
  // 整理过程中本地的顺序。null 表示直接用服务器给的数据
  const [draft, setDraft] = useState<string[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // 正在拖着：和“有拖着的那一项”是同一件事
  const dragging = activeId !== null;
  const [overlayWidth, setOverlayWidth] = useState<number | undefined>(undefined);
  // 还没做完的服务器操作数。不为 0 时说明本地的顺序还没全部存到服务器上。
  const [pending, setPending] = useState(0);
  const saving = pending > 0;

  // 服务器上的数据变了（一次操作做完了）就用服务器的数据校准本地记的顺序。
  // 正在拖动、或者还有改动没存完的时候先不打扰；等存完会再渲染一次，那时再校准。
  const [syncedTo, setSyncedTo] = useState(server);
  if (server !== syncedTo && !dragging && !saving) {
    setSyncedTo(server);
    if (draft) setDraft(server.map((item) => item.id));
    onSynced?.();
  }

  const order = draft ?? server.map((item) => item.id);
  // 改本地的顺序：交给服务器另用 dispatch。previous 是现在的顺序
  const setOrder = (update: (previous: string[]) => string[]) =>
    setDraft((previous) => update(previous ?? server.map((item) => item.id)));
  const byId = new Map(server.map((item) => [item.id, item]));
  // 服务器上已经没有的不显示
  const shown = order.flatMap((id) => byId.get(id) ?? []);

  // 排队的保存操作，记着最后一个。
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  // 拖动结束时要用最新的顺序，而事件处理函数拿到的是渲染那一刻的，所以另记一份。
  const latest = useRef(shown);
  // 失败回滚时要恢复到最新的服务器列表，而不是触发操作那一刻闭包里捕获的旧列表
  const serverRef = useRef(server);
  useEffect(() => {
    latest.current = shown;
    serverRef.current = server;
  }, [shown, server]);

  // 排队调用服务器。出了错就提示，并且回到服务器上的状态。
  async function enqueue(work: () => Promise<unknown>): Promise<void> {
    // 保存操作一个接一个地做，同时发出去的话，后发的可能先被执行，最后留在服务器上的就不是最后一步。
    const turn = saveQueue.current.catch(() => undefined).then(work);
    saveQueue.current = turn;
    try {
      await turn;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "没有保存成功，请稍后再试");
      router.refresh();
    } finally {
      setPending((count) => Math.max(0, count - 1));
    }
  }

  /**
   * 排队调用服务器并等待它完成（比如弹窗确认删除），加减计数成对出现。
   */
  const runAction = (work: () => Promise<unknown>): Promise<void> => {
    setPending((count) => count + 1);
    return enqueue(work);
  };

  /**
   * 记一笔“还没做完的操作”，再在 transition 里调用服务器。
   * 加一要在 startTransition 外面：放进 transition 的更新是低优先级的，React 可能先处理做完时的减一、
   * 后处理这边的加一，中间会有一瞬间显示“没有在保存”，“完成整理”就能点了，其实还有操作排着队。
   */
  const dispatch = (work: () => Promise<unknown>) => {
    setPending((count) => count + 1);
    startTransition(() => enqueue(work));
  };

  // 整张卡片（盒子格子）就是把手，所以什么时候算“在拖”要分鼠标和手指。
  // 鼠标：按住挪过 6 像素才算拖。卡片还是链接，不挪、只是点一下的话照样点开详情，不会误触发。
  // 手指：按住不动一小会儿（长按）才算拖。一按上去就滑动的是滚页面，不是拖（见 arrange-bits.tsx 的 touch-manipulation）；
  // 长按之后拖动库自己会拦住页面的滚动，手指怎么挪卡片就怎么走
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const finishDrag = () => {
    setActiveId(null);
    setOverlayWidth(undefined);
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    setActiveId(String(active.id));
    setOverlayWidth(active.rect.current.initial?.width);
  };

  const resetOrder = () => setDraft(serverRef.current.map((item) => item.id));

  const startArranging = () => {
    setDraft(server.map((item) => item.id));
    setArranging(true);
  };

  const stopArranging = () => {
    setArranging(false);
    // 操作都已经存完了，本地记的顺序可以放掉，换成服务器上的
    setDraft(null);
  };

  return {
    shown,
    order,
    arranging,
    activeId,
    overlayWidth,
    saving,
    sensors,
    latest,
    startArranging,
    stopArranging,
    setOrder,
    resetOrder,
    handleDragStart,
    finishDrag,
    dispatch,
    runAction,
  };
}
