import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  reload: () => Promise<void>;
}

type Key = string | number | undefined;

/**
 * Promise를 돌려주는 함수를 불러서 로딩·에러·데이터 상태로 관리한다.
 * key가 바뀌면(예: 다른 자료로 이동) 다시 불러오고, 이전 key의 결과는 보여주지 않는다.
 */
export function useAsync<T>(
  load: () => Promise<T>,
  key: Key = '',
): AsyncState<T> {
  const [state, setState] = useState<{
    key?: Key;
    loaded: boolean;
    data?: T;
    error?: Error;
  }>({ loaded: false });
  const loadRef = useRef(load);
  const keyRef = useRef(key);
  // 늦게 도착한 이전 요청의 결과가 최신 결과를 덮어쓰지 않도록 요청 번호를 센다.
  const latest = useRef(0);

  useLayoutEffect(() => {
    loadRef.current = load;
    keyRef.current = key;
  });

  const reload = useCallback(async () => {
    const id = ++latest.current;
    const forKey = keyRef.current;
    try {
      const data = await loadRef.current();
      if (id === latest.current) setState({ key: forKey, loaded: true, data });
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e));
      if (id === latest.current) setState({ key: forKey, loaded: true, error });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, key]);

  const current = state.loaded && state.key === key;
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: !current,
    reload,
  };
}

/** active가 true인 동안 intervalMs마다 callback을 부른다 (처리 중인 자료 상태 확인용). */
export function usePolling(
  active: boolean,
  callback: () => void,
  intervalMs = 2000,
) {
  const saved = useRef(callback);
  useLayoutEffect(() => {
    saved.current = callback;
  });
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => saved.current(), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);
}
