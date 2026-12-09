import {capitalize, SignalExtensions} from '@canvas-commons/core';
import {
  getPropertiesOf,
  PropertyMetadata,
} from '../decorators/propertyMetadata';

export function makeSignalExtensions<TSetterValue, TValue extends TSetterValue>(
  meta: Partial<PropertyMetadata<TValue>> = {},
  owner?: object,
  name?: string,
) {
  const extensions: Partial<SignalExtensions<TSetterValue, TValue>> = {};

  if (name && owner) {
    const setter =
      meta.setter ?? findDeclaredConventionMethod(owner, 'set', name);
    if (setter) {
      extensions.setter = setter.bind(owner);
    }

    const getter =
      meta.getter ?? findDeclaredConventionMethod(owner, 'get', name);
    if (getter) {
      extensions.getter = getter.bind(owner);
    }

    const tweener =
      meta.tweener ?? findDeclaredConventionMethod(owner, 'tween', name);
    if (tweener) {
      extensions.tweener = tweener.bind(owner);
    }
  }

  return extensions;
}

/** The `${prefix}${Name}` method, when the class that defines it has the signal. */
export function findDeclaredConventionMethod(
  owner: object,
  prefix: string,
  name: string,
) {
  const methodName = `${prefix}${capitalize(name)}`;
  for (
    let proto: object | null = owner;
    proto;
    proto = Object.getPrototypeOf(proto)
  ) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, methodName);
    if (descriptor) {
      const method: unknown = descriptor.value;
      return typeof method === 'function' && declaresSignal(proto, name)
        ? method
        : undefined;
    }
  }
  return undefined;
}

function declaresSignal(proto: object, name: string): boolean {
  const properties = getPropertiesOf(proto);
  return (
    Object.prototype.hasOwnProperty.call(properties, name) ||
    Object.values(properties).some(meta =>
      meta.compoundEntries.some(([, property]) => property === name),
    )
  );
}
