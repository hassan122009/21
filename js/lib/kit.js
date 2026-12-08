// واجهة موحّدة لـ Preact + htm. كل الشاشات تستورد من هنا فقط:
//   import { html, useState, useEffect } from '../lib/kit.js';
import { h, render, Fragment, Component, createContext, cloneElement } from 'preact';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useContext, useReducer, useErrorBoundary, useId } from 'preact/hooks';
import htm from 'htm';

export const html = htm.bind(h);
export {
  h, render, Fragment, Component, createContext, cloneElement,
  useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useContext, useReducer, useErrorBoundary, useId,
};
